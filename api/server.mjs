// Mock Payments API used as the system under test for the API suite.
// It mimics common rules of real payment providers: authentication,
// integer amounts in minor units (cents), idempotency keys, partial refunds
// and currency conversion with banker's rounding.
// No external dependencies: runs with plain Node.js.

import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 3100);
const API_KEY = process.env.API_KEY ?? 'sk_test_fintech_qa';

const SUPPORTED_CURRENCIES = ['BRL', 'EUR', 'USD'];
const MAX_AMOUNT = 10_000_000; // 100,000.00 in minor units

// Fixed rates against USD so quotes are deterministic in tests.
const USD_RATES = { USD: 1, EUR: 0.9217, BRL: 5.4321 };

const PAYMENT_METHODS = {
  tok_visa: { outcome: 'succeeded' },
  tok_mastercard: { outcome: 'succeeded' },
  tok_declined: { outcome: 'failed', code: 'card_declined' },
  tok_insufficient_funds: { outcome: 'failed', code: 'insufficient_funds' },
};

const payments = new Map();
const idempotency = new Map(); // key -> { fingerprint, status, body }

/** Round half to even (banker's rounding) to an integer. */
function roundHalfEven(value) {
  const floor = Math.floor(value);
  const diff = value - floor;
  const EPS = 1e-9;
  if (diff > 0.5 + EPS) return floor + 1;
  if (diff < 0.5 - EPS) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function error(res, status, code, message) {
  send(res, status, { error: { code, message } });
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return Symbol.for('invalid-json');
  }
}

function validatePayment(body) {
  const { amount, currency, payment_method: method } = body;
  if (!Number.isInteger(amount)) return ['invalid_amount', 'amount must be an integer in minor units (cents)'];
  if (amount <= 0) return ['invalid_amount', 'amount must be greater than zero'];
  if (amount > MAX_AMOUNT) return ['amount_too_large', `amount must be at most ${MAX_AMOUNT}`];
  if (!SUPPORTED_CURRENCIES.includes(currency)) return ['unsupported_currency', `currency must be one of ${SUPPORTED_CURRENCIES.join(', ')}`];
  if (!(method in PAYMENT_METHODS)) return ['invalid_payment_method', 'unknown payment_method token'];
  return null;
}

async function createPayment(req, res) {
  const key = req.headers['idempotency-key'];
  if (!key) return error(res, 400, 'missing_idempotency_key', 'Idempotency-Key header is required');

  const body = await readJson(req);
  if (body === Symbol.for('invalid-json')) return error(res, 400, 'invalid_json', 'body must be valid JSON');

  const fingerprint = JSON.stringify([body.amount, body.currency, body.payment_method, body.description ?? null]);
  const previous = idempotency.get(key);
  if (previous) {
    if (previous.fingerprint !== fingerprint) {
      return error(res, 409, 'idempotency_conflict', 'Idempotency-Key was already used with a different request body');
    }
    return send(res, previous.status, previous.body, { 'Idempotent-Replayed': 'true' });
  }

  const invalid = validatePayment(body);
  if (invalid) return error(res, 422, ...invalid);

  const result = PAYMENT_METHODS[body.payment_method];
  const payment = {
    id: `pay_${randomUUID().replaceAll('-', '').slice(0, 24)}`,
    object: 'payment',
    amount: body.amount,
    currency: body.currency,
    description: body.description ?? null,
    status: result.outcome,
    failure_code: result.code ?? null,
    amount_refunded: 0,
    refunds: [],
    created_at: new Date().toISOString(),
  };
  payments.set(payment.id, payment);

  const status = payment.status === 'succeeded' ? 201 : 402;
  idempotency.set(key, { fingerprint, status, body: payment });
  return send(res, status, payment);
}

async function createRefund(req, res, paymentId) {
  const payment = payments.get(paymentId);
  if (!payment) return error(res, 404, 'payment_not_found', 'payment does not exist');
  if (payment.status === 'failed') return error(res, 422, 'payment_not_refundable', 'failed payments cannot be refunded');

  const body = await readJson(req);
  if (body === Symbol.for('invalid-json')) return error(res, 400, 'invalid_json', 'body must be valid JSON');

  const remaining = payment.amount - payment.amount_refunded;
  const amount = body.amount ?? remaining;
  if (!Number.isInteger(amount) || amount <= 0) return error(res, 422, 'invalid_amount', 'refund amount must be a positive integer');
  if (amount > remaining) return error(res, 422, 'refund_exceeds_balance', `only ${remaining} can still be refunded`);

  const refund = { id: `re_${randomUUID().replaceAll('-', '').slice(0, 24)}`, amount, created_at: new Date().toISOString() };
  payment.refunds.push(refund);
  payment.amount_refunded += amount;
  payment.status = payment.amount_refunded === payment.amount ? 'refunded' : 'partially_refunded';
  return send(res, 201, { refund, payment });
}

function quote(res, url) {
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const amount = Number(url.searchParams.get('amount'));
  if (!SUPPORTED_CURRENCIES.includes(from) || !SUPPORTED_CURRENCIES.includes(to)) {
    return error(res, 422, 'unsupported_currency', `currencies must be one of ${SUPPORTED_CURRENCIES.join(', ')}`);
  }
  if (!Number.isInteger(amount) || amount <= 0) return error(res, 422, 'invalid_amount', 'amount must be a positive integer in minor units');

  const rate = USD_RATES[to] / USD_RATES[from];
  const converted = roundHalfEven(amount * rate);
  return send(res, 200, { from, to, amount, rate: Number(rate.toFixed(6)), converted_amount: converted, rounding: 'half_even' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { status: 'ok' });

  if (req.headers.authorization !== `Bearer ${API_KEY}`) {
    return error(res, 401, 'unauthorized', 'missing or invalid API key');
  }

  if (req.method === 'POST' && url.pathname === '/v1/payments') return createPayment(req, res);

  const paymentMatch = url.pathname.match(/^\/v1\/payments\/([\w-]+)$/);
  if (req.method === 'GET' && paymentMatch) {
    const payment = payments.get(paymentMatch[1]);
    return payment ? send(res, 200, payment) : error(res, 404, 'payment_not_found', 'payment does not exist');
  }

  const refundMatch = url.pathname.match(/^\/v1\/payments\/([\w-]+)\/refunds$/);
  if (req.method === 'POST' && refundMatch) return createRefund(req, res, refundMatch[1]);

  if (req.method === 'GET' && url.pathname === '/v1/fx/quote') return quote(res, url);

  return error(res, 404, 'not_found', 'route not found');
});

server.listen(PORT, () => console.log(`Payments API listening on http://localhost:${PORT}`));
