import { randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';

export type Currency = 'BRL' | 'EUR' | 'USD';

export interface PaymentRequest {
  amount: unknown;
  currency: unknown;
  payment_method: string;
  description?: string;
}

export interface Payment {
  id: string;
  object: 'payment';
  amount: number;
  currency: Currency;
  description: string | null;
  status: 'succeeded' | 'failed' | 'partially_refunded' | 'refunded';
  failure_code: string | null;
  amount_refunded: number;
  refunds: { id: string; amount: number; created_at: string }[];
  created_at: string;
}

export const validPayment = (overrides: Partial<PaymentRequest> = {}): PaymentRequest => ({
  amount: 15_990,
  currency: 'BRL',
  payment_method: 'tok_visa',
  description: 'Order #1001',
  ...overrides,
});

/** Thin client over the Payments API so specs read like business rules. */
export class PaymentsClient {
  constructor(private readonly request: APIRequestContext) {}

  create(body: PaymentRequest, idempotencyKey: string | null = randomUUID()): Promise<APIResponse> {
    const headers: Record<string, string> = {};
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    return this.request.post('/v1/payments', { data: body, headers });
  }

  get(id: string): Promise<APIResponse> {
    return this.request.get(`/v1/payments/${id}`);
  }

  refund(id: string, amount?: number): Promise<APIResponse> {
    return this.request.post(`/v1/payments/${id}/refunds`, { data: amount === undefined ? {} : { amount } });
  }

  quote(from: string, to: string, amount: number): Promise<APIResponse> {
    return this.request.get('/v1/fx/quote', { params: { from, to, amount } });
  }

  /** Creates a successful payment and returns its body. */
  async createSucceeded(overrides: Partial<PaymentRequest> = {}): Promise<Payment> {
    const response = await this.create(validPayment(overrides));
    if (response.status() !== 201) throw new Error(`Expected 201, got ${response.status()}: ${await response.text()}`);
    return response.json();
  }
}
