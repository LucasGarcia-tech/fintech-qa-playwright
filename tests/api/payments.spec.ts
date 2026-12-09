import { test, expect } from '../support/fixtures';
import { validPayment, type Payment } from '../support/payments-client';

test.describe('Payments API: create payment', () => {
  test('creates a payment and returns it with status succeeded @smoke', async ({ payments }) => {
    const response = await payments.create(validPayment());

    expect(response.status()).toBe(201);
    const payment: Payment = await response.json();
    expect(payment).toMatchObject({
      object: 'payment',
      amount: 15_990,
      currency: 'BRL',
      status: 'succeeded',
      amount_refunded: 0,
      failure_code: null,
    });
    expect(payment.id).toMatch(/^pay_[a-f0-9]{24}$/);
    expect(Date.parse(payment.created_at)).not.toBeNaN();
  });

  test('created payment can be retrieved by id', async ({ payments }) => {
    const created = await payments.createSucceeded();

    const response = await payments.get(created.id);

    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual(created);
  });

  test('unknown payment id returns 404', async ({ payments }) => {
    const response = await payments.get('pay_doesnotexist');

    expect(response.status()).toBe(404);
    expect((await response.json()).error.code).toBe('payment_not_found');
  });

  test.describe('amount validation (minor units)', () => {
    const invalidAmounts = [
      { label: 'decimal value', amount: 159.9, code: 'invalid_amount' },
      { label: 'zero', amount: 0, code: 'invalid_amount' },
      { label: 'negative', amount: -100, code: 'invalid_amount' },
      { label: 'numeric string', amount: '15990', code: 'invalid_amount' },
      { label: 'null', amount: null, code: 'invalid_amount' },
      { label: 'above the limit', amount: 10_000_001, code: 'amount_too_large' },
    ];

    for (const { label, amount, code } of invalidAmounts) {
      test(`rejects ${label} with 422 ${code}`, async ({ payments }) => {
        const response = await payments.create(validPayment({ amount }));

        expect(response.status()).toBe(422);
        expect((await response.json()).error.code).toBe(code);
      });
    }

    test('accepts the boundaries: 1 cent and the maximum amount', async ({ payments }) => {
      for (const amount of [1, 10_000_000]) {
        const response = await payments.create(validPayment({ amount }));
        expect(response.status(), `amount ${amount}`).toBe(201);
      }
    });
  });

  test('rejects an unsupported currency', async ({ payments }) => {
    const response = await payments.create(validPayment({ currency: 'GBP' }));

    expect(response.status()).toBe(422);
    expect((await response.json()).error.code).toBe('unsupported_currency');
  });

  test.describe('card outcomes', () => {
    const declines = [
      { token: 'tok_declined', code: 'card_declined' },
      { token: 'tok_insufficient_funds', code: 'insufficient_funds' },
    ];

    for (const { token, code } of declines) {
      test(`${token} returns 402 and a failed payment with ${code}`, async ({ payments }) => {
        const response = await payments.create(validPayment({ payment_method: token }));

        expect(response.status()).toBe(402);
        expect(await response.json()).toMatchObject({ status: 'failed', failure_code: code, amount_refunded: 0 });
      });
    }
  });
});

test.describe('Payments API: idempotency', () => {
  test('retrying with the same key does not charge twice', async ({ payments }) => {
    const key = `order-1001-${Date.now()}`;

    const first = await payments.create(validPayment(), key);
    const retry = await payments.create(validPayment(), key);

    expect(first.status()).toBe(201);
    expect(retry.status()).toBe(201);
    expect(retry.headers()['idempotent-replayed']).toBe('true');
    expect((await retry.json()).id).toBe((await first.json()).id);
  });

  test('reusing a key with a different body is rejected with 409', async ({ payments }) => {
    const key = `order-1002-${Date.now()}`;

    await payments.create(validPayment({ amount: 1_000 }), key);
    const conflicting = await payments.create(validPayment({ amount: 2_000 }), key);

    expect(conflicting.status()).toBe(409);
    expect((await conflicting.json()).error.code).toBe('idempotency_conflict');
  });

  test('a payment request without Idempotency-Key is rejected', async ({ payments }) => {
    const response = await payments.create(validPayment(), null);

    expect(response.status()).toBe(400);
    expect((await response.json()).error.code).toBe('missing_idempotency_key');
  });

  test('concurrent retries with the same key create a single payment', async ({ payments }) => {
    const key = `order-1003-${Date.now()}`;

    const responses = await Promise.all(Array.from({ length: 5 }, () => payments.create(validPayment(), key)));
    const ids = new Set(await Promise.all(responses.map(async (r) => (await r.json()).id)));

    expect(ids.size).toBe(1);
  });
});

test.describe('Payments API: security', () => {
  test('requests without a valid API key are rejected with 401', async ({ playwright, baseURL }) => {
    for (const authorization of [undefined, 'Bearer sk_test_wrong', 'sk_test_fintech_qa']) {
      const anonymous = await playwright.request.newContext({
        baseURL,
        extraHTTPHeaders: authorization ? { Authorization: authorization } : {},
      });
      const response = await anonymous.post('/v1/payments', { data: validPayment(), headers: { 'Idempotency-Key': 'k' } });

      expect(response.status(), `Authorization: ${authorization ?? '(none)'}`).toBe(401);
      await anonymous.dispose();
    }
  });
});
