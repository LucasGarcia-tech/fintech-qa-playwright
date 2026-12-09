import { test, expect } from '../support/fixtures';
import { validPayment } from '../support/payments-client';

test.describe('Payments API: refunds', () => {
  test('partial refunds accumulate until the payment is fully refunded', async ({ payments }) => {
    const payment = await payments.createSucceeded({ amount: 10_000 });

    const first = await payments.refund(payment.id, 3_000);
    expect(first.status()).toBe(201);
    expect((await first.json()).payment).toMatchObject({ status: 'partially_refunded', amount_refunded: 3_000 });

    const second = await payments.refund(payment.id, 7_000);
    expect(second.status()).toBe(201);
    expect((await second.json()).payment).toMatchObject({ status: 'refunded', amount_refunded: 10_000 });

    const stored = await (await payments.get(payment.id)).json();
    expect(stored.refunds.map((r: { amount: number }) => r.amount)).toEqual([3_000, 7_000]);
  });

  test('refund without amount refunds the remaining balance', async ({ payments }) => {
    const payment = await payments.createSucceeded({ amount: 4_550 });
    await payments.refund(payment.id, 550);

    const response = await payments.refund(payment.id);

    expect(response.status()).toBe(201);
    expect((await response.json()).refund.amount).toBe(4_000);
  });

  test('cannot refund more than the remaining balance', async ({ payments }) => {
    const payment = await payments.createSucceeded({ amount: 5_000 });
    await payments.refund(payment.id, 4_000);

    const response = await payments.refund(payment.id, 1_001);

    expect(response.status()).toBe(422);
    expect((await response.json()).error.code).toBe('refund_exceeds_balance');
    const stored = await (await payments.get(payment.id)).json();
    expect(stored.amount_refunded, 'balance must not change after a rejected refund').toBe(4_000);
  });

  test('cannot refund a fully refunded payment', async ({ payments }) => {
    const payment = await payments.createSucceeded({ amount: 1_000 });
    await payments.refund(payment.id);

    const response = await payments.refund(payment.id, 1);

    expect(response.status()).toBe(422);
    expect((await response.json()).error.code).toBe('refund_exceeds_balance');
  });

  test('failed payments cannot be refunded', async ({ payments }) => {
    const failed = await (await payments.create(validPayment({ payment_method: 'tok_declined' }))).json();

    const response = await payments.refund(failed.id, 100);

    expect(response.status()).toBe(422);
    expect((await response.json()).error.code).toBe('payment_not_refundable');
  });

  for (const amount of [0, -1, 10.5]) {
    test(`rejects invalid refund amount ${amount}`, async ({ payments }) => {
      const payment = await payments.createSucceeded();

      const response = await payments.refund(payment.id, amount);

      expect(response.status()).toBe(422);
      expect((await response.json()).error.code).toBe('invalid_amount');
    });
  }
});
