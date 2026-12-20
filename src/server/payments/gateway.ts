export interface PaymentRequest {
  /**
   * Identifies one payment. However often the same key is sent, the provider pays at most once. This
   * relies on the provider remembering keys for good; one that forgets them would need a look-up first.
   */
  idempotencyKey: string;
  amountMinor: bigint;
  currency: string;
}

export interface PaymentGateway {
  /**
   * Asks the provider to pay. Resolving means only that the request was accepted: whether the money
   * moved is told by a webhook. Throwing means the outcome is UNKNOWN, not that it failed, so the only
   * safe answer is to ask again with the same key.
   */
  createPayment(request: PaymentRequest): Promise<{ reference: string }>;
}
