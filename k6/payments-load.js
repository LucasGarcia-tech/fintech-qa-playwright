// k6 load test for the Payments API.
// Profile: ramp to 20 virtual users, hold, ramp down (about 40s in total).
// Run: k6 run k6/payments-load.js   (API must be running: npm run api:start)

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3100';
const API_KEY = __ENV.API_KEY || 'sk_test_fintech_qa';

const paymentDuration = new Trend('payment_create_duration', true);
const businessErrors = new Rate('business_errors');

export const options = {
  scenarios: {
    checkout_traffic: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '10s', target: 20 },
        { duration: '20s', target: 20 },
        { duration: '10s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<300'],
    payment_create_duration: ['p(95)<300', 'p(99)<500'],
    business_errors: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

const headers = (extra = {}) => ({
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}`, ...extra },
});

export default function () {
  group('create payment and refund', () => {
    const key = `k6-${__VU}-${__ITER}-${Date.now()}`;
    const amount = 1000 + Math.floor(Math.random() * 99000);

    const created = http.post(
      `${BASE_URL}/v1/payments`,
      JSON.stringify({ amount, currency: 'BRL', payment_method: 'tok_visa' }),
      headers({ 'Idempotency-Key': key }),
    );
    paymentDuration.add(created.timings.duration);

    const ok = check(created, {
      'payment created (201)': (r) => r.status === 201,
      'amount preserved': (r) => r.json('amount') === amount,
    });
    businessErrors.add(!ok);
    if (!ok) return;

    const retry = http.post(
      `${BASE_URL}/v1/payments`,
      JSON.stringify({ amount, currency: 'BRL', payment_method: 'tok_visa' }),
      headers({ 'Idempotency-Key': key }),
    );
    businessErrors.add(!check(retry, { 'retry is idempotent': (r) => r.json('id') === created.json('id') }));

    const refund = http.post(`${BASE_URL}/v1/payments/${created.json('id')}/refunds`, JSON.stringify({}), headers());
    businessErrors.add(!check(refund, { 'full refund (201)': (r) => r.status === 201 && r.json('payment.status') === 'refunded' }));
  });

  group('fx quote', () => {
    const res = http.get(`${BASE_URL}/v1/fx/quote?from=EUR&to=BRL&amount=10000`, headers());
    businessErrors.add(!check(res, { 'quote ok (200)': (r) => r.status === 200 }));
  });

  sleep(0.5);
}
