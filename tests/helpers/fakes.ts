import type { AnnuityDirectory, AnnuityPolicyDetails } from "@/server/annuity/directory";
import type { Dependencies } from "@/server/container";
import { createLogger } from "@/server/logger";
import { createMockPaymentGateway } from "@/server/payments/mock-gateway";
import type { FileStorage } from "@/server/storage/file-storage";
import { testDb } from "./db";

export class FakeStorage implements FileStorage {
  readonly files = new Map<string, Buffer>();
  /** Set to make the nth upload fail (1 = the first). */
  failOnPut = 0;
  private puts = 0;

  async put(key: string, bytes: Buffer) {
    if (++this.puts === this.failOnPut) throw new Error("storage is down");
    this.files.set(key, bytes);
  }
  async signedUrl(key: string, expiresInSeconds: number) {
    return `https://storage.test/${key}?expires=${expiresInSeconds}`;
  }
  async remove(keys: string[]) {
    keys.forEach((k) => this.files.delete(k));
  }
}

/** Stands in for the annuity platform. Throws for a policy it was not given, as if it were down. */
export class FakeDirectory implements AnnuityDirectory {
  readonly policies = new Map<string, AnnuityPolicyDetails>();
  /** Every policy asked for, in order. */
  readonly calls: string[] = [];
  /** Set to hold every answer until it resolves. */
  hold: Promise<void> | undefined;

  async getPolicy(policyId: string) {
    this.calls.push(policyId);
    await this.hold;
    const details = this.policies.get(policyId);
    if (!details) throw new Error("annuity platform is down");
    return details;
  }
}

export const NOW = new Date("2026-12-20T12:00:00Z");

export function fakeDependencies(overrides: Partial<Dependencies> = {}): Dependencies {
  return {
    prisma: testDb(),
    storage: new FakeStorage(),
    directory: new FakeDirectory(),
    payments: createMockPaymentGateway({ prisma: testDb(), mode: "normal", deliver: () => {} }),
    email: null,
    appUrl: "http://localhost:3001",
    logger: createLogger({ level: "silent" }),
    clock: () => NOW,
    sleep: async () => {},
    ...overrides,
  };
}
