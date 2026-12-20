export interface Email {
  /** The same key is delivered once, so it is safe to send again after no answer. */
  idempotencyKey: string;
  to: string;
  subject: string;
  text: string;
}

export interface EmailSender {
  /** "refused" is final. Throwing means it is worth trying again. */
  send(email: Email): Promise<"sent" | "refused">;
}
