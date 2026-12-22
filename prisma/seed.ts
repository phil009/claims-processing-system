/**
 * Demo seed: fictional people, policies and claims. Safe to re-run (it resets application data).
 *
 * Staff and claimant accounts (Supabase auth + application users), policyholders,
 * policies covering every coverage-rule case, two annuities with a reported death, beneficiaries, and
 * claims in every status with matching history, payments, notifications and audit entries. Claims have
 * no documents: file a new one to see the document viewer.
 *
 * Every name, policy number and email here is invented. The `.test` TLD is reserved and never
 * delivers mail.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { createClient } from "@supabase/supabase-js";
import { PrismaClient, type ClaimStatus, type Role } from "../src/generated/prisma/client";
import { databaseTls } from "../src/server/database-connection";
import { notificationFor } from "../src/server/domain/notification";
import { assertSeedTarget } from "./seed-guard";

const DATABASE_URL = requireEnv("DATABASE_URL");
const SUPABASE_URL = requireEnv("NEXT_PUBLIC_SUPABASE_URL");
const SUPABASE_SECRET_KEY = requireEnv("SUPABASE_SECRET_KEY");
const SEED_USER_PASSWORD = requireEnv("SEED_USER_PASSWORD");

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Seed: ${name} is not set (see .env.example).`);
  return value;
}

/** DATABASE_CA_CERT holds the certificate itself; for scripts run by hand it may also be its path. */
function caCertificate(): string | undefined {
  const value = process.env["DATABASE_CA_CERT"];
  if (!value || value.includes("BEGIN CERTIFICATE")) return value || undefined;
  if (!existsSync(value)) throw new Error("Seed: DATABASE_CA_CERT is neither a certificate nor a file.");
  return readFileSync(value, "utf8");
}

// Checked before connecting to anything: the seed empties every table.
assertSeedTarget(DATABASE_URL, SUPABASE_URL, {
  target: process.env["SEED_TARGET"],
  projectRef: process.env["SEED_PROJECT_REF"],
});

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: DATABASE_URL, ssl: databaseTls(DATABASE_URL, caCertificate()) }),
});
const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ---------------------------------------------------------------- people

const STAFF: { email: string; fullName: string; role: Role }[] = [
  { email: "admin@lifecore.test", fullName: "Adaeze Okonkwo", role: "ADMIN" },
  { email: "officer.bello@lifecore.test", fullName: "Tunde Bello", role: "CLAIMS_OFFICER" },
  { email: "officer.eze@lifecore.test", fullName: "Ngozi Eze", role: "CLAIMS_OFFICER" },
  { email: "officer.lawal@lifecore.test", fullName: "Ibrahim Lawal", role: "CLAIMS_OFFICER" },
];

const CLAIMANTS = [
  { email: "amaka.nwosu@example.test", fullName: "Amaka Nwosu" },
  { email: "segun.adeyemi@example.test", fullName: "Segun Adeyemi" },
  { email: "fatima.musa@example.test", fullName: "Fatima Musa" },
  { email: "chidi.obi@example.test", fullName: "Chidi Obi" },
];

/** Creates the Supabase auth user, or reuses it if it already exists. Returns its id. */
async function ensureAuthUser(email: string): Promise<string> {
  const created = await supabase.auth.admin.createUser({
    email,
    password: SEED_USER_PASSWORD,
    email_confirm: true,
  });
  if (created.data.user) return created.data.user.id;

  for (let page = 1; page < 50; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = data.users.find((u) => u.email === email);
    if (found) {
      await supabase.auth.admin.updateUserById(found.id, { password: SEED_USER_PASSWORD });
      return found.id;
    }
    if (data.users.length < 200) break;
  }
  throw new Error(`Seed: could not create or find auth user (${created.error?.message ?? "unknown"})`);
}

// ---------------------------------------------------------------- helpers

const NAIRA = 100n; // minor units per naira
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const at = (iso: string) => new Date(iso);

/** Documents belong to claims, so they go when the claims do. */
async function clearStoredDocuments() {
  const bucket = supabase.storage.from(process.env.SUPABASE_STORAGE_BUCKET || "claim-documents");
  for (;;) {
    const { data, error } = await bucket.list("claims", { limit: 100 });
    if (error) throw error;
    if (data.length === 0) return;
    const removed = await bucket.remove(data.map((f) => `claims/${f.name}`));
    if (removed.error) throw removed.error;
  }
}

async function resetApplicationData() {
  await prisma.$transaction([
    // The audit log is append-only via trigger; bypass triggers for this reset only.
    prisma.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    prisma.$executeRawUnsafe(`
      TRUNCATE TABLE audit_log, notifications, payment_webhook_events, mock_payments, payouts, info_requests,
        claim_status_history, claim_documents, claims, death_settlements, annuity_events, beneficiaries, policies, customers, users
      RESTART IDENTITY CASCADE`),
  ]);
}

// ---------------------------------------------------------------- main

async function main() {
  console.log("Seeding LifeCore Claims demo data…");
  await resetApplicationData();
  await clearStoredDocuments();

  const users: Record<string, { id: string; fullName: string; role: Role }> = {};
  for (const person of [...STAFF, ...CLAIMANTS.map((c) => ({ ...c, role: "CLAIMANT" as Role }))]) {
    const id = await ensureAuthUser(person.email);
    await prisma.user.create({
      data: { id, email: person.email, fullName: person.fullName, role: person.role },
    });
    users[person.email] = { id, fullName: person.fullName, role: person.role };
  }
  const u = (email: string) => users[email]!;
  const [amaka, segun, fatima, chidi] = CLAIMANTS.map((c) => u(c.email));
  const bello = u("officer.bello@lifecore.test");
  const eze = u("officer.eze@lifecore.test");
  const admin = u("admin@lifecore.test");

  // Policies chosen to exercise each coverage rule in Phase 2.
  const policyDefs = [
    {
      no: "LC-TL-100001",
      holder: "Emeka Nwosu",
      dob: "1958-03-14",
      product: "TERM_LIFE",
      status: "ACTIVE",
      sum: 15_000_000n,
      start: "2012-06-01",
      end: "2032-06-01",
      bene: amaka,
    },
    {
      no: "LC-WL-100002",
      holder: "Bola Adeyemi",
      dob: "1949-11-02",
      product: "WHOLE_LIFE",
      status: "ACTIVE",
      sum: 25_000_000n,
      start: "2005-01-15",
      end: null,
      bene: segun,
    },
    {
      no: "LC-TL-100004",
      holder: "Kelechi Obi",
      dob: "1962-01-30",
      product: "TERM_LIFE",
      status: "ACTIVE",
      sum: 12_000_000n,
      start: "2018-02-01",
      end: "2038-02-01",
      bene: chidi,
    },
    {
      no: "LC-TL-100005",
      holder: "Musa Danjuma",
      dob: "1960-05-05",
      product: "TERM_LIFE",
      status: "LAPSED",
      sum: 10_000_000n,
      start: "2010-01-01",
      end: "2030-01-01",
      bene: amaka,
    },
    {
      no: "LC-SV-100006",
      holder: "Yemi Alade",
      dob: "1970-08-08",
      product: "SAVINGS_ONLY",
      status: "ACTIVE",
      sum: 2_000_000n,
      start: "2019-04-01",
      end: null,
      bene: segun,
    },
    {
      no: "LC-TL-100007",
      holder: "Grace Etim",
      dob: "1957-12-12",
      product: "TERM_LIFE",
      status: "ACTIVE",
      sum: 9_000_000n,
      start: "2001-03-01",
      end: "2021-03-01",
      bene: fatima,
    },
    {
      no: "LC-WL-100008",
      holder: "Peter Okafor",
      dob: "1951-04-19",
      product: "WHOLE_LIFE",
      status: "ACTIVE",
      sum: 30_000_000n,
      start: "2008-10-10",
      end: null,
      bene: chidi,
    },
    {
      no: "LC-TL-100009",
      holder: "Uche Nwosu",
      dob: "1963-09-27",
      product: "TERM_LIFE",
      status: "ACTIVE",
      sum: 6_000_000n,
      start: "2017-05-01",
      end: "2037-05-01",
      bene: amaka,
    },
    // Left without a claim, to file one in a demo. The end-to-end test uses it too.
    {
      no: "LC-TL-100010",
      holder: "Halima Musa",
      dob: "1961-06-21",
      product: "TERM_LIFE",
      status: "ACTIVE",
      sum: 8_000_000n,
      start: "2016-09-01",
      end: "2036-09-01",
      bene: fatima,
    },
  ] as const;

  const policies: Record<string, string> = {};
  const benefits: Record<string, bigint> = {}; // payable on death, to all beneficiaries
  for (const p of policyDefs) {
    const customer = await prisma.customer.create({
      data: { fullName: p.holder, dateOfBirth: day(p.dob), kycStatus: "VERIFIED" },
    });
    const policy = await prisma.policy.create({
      data: {
        policyNumber: p.no,
        customerId: customer.id,
        productType: p.product,
        status: p.status,
        sumAssuredMinor: p.sum * NAIRA,
        coverageStartDate: day(p.start),
        coverageEndDate: p.end ? day(p.end) : null,
        beneficiaries: { create: { fullName: p.bene!.fullName, shareBps: 10_000 } },
      },
    });
    policies[p.no] = policy.id;
    benefits[p.no] = p.sum * NAIRA;
  }

  // Annuities, as they look after the annuity platform has reported a death and we have the names.
  // "DEMO" keeps these numbers apart from the ones the annuity platform issues.
  const annuityDefs = [
    {
      no: "LCA-DEMO-0001",
      holder: "Aisha Musa",
      dob: "1955-07-21",
      death: "2026-10-12",
      fund: 480_000_000n,
      refund: 4_000_000n,
    },
    {
      no: "LCA-DEMO-0002",
      holder: "Garba Musa",
      dob: "1950-02-11",
      death: "2026-04-10",
      fund: 310_000_000n,
      refund: 0n,
    },
  ];
  for (const a of annuityDefs) {
    const customer = await prisma.customer.create({
      data: { fullName: a.holder, dateOfBirth: day(a.dob), kycStatus: "VERIFIED" },
    });
    const policy = await prisma.policy.create({
      data: {
        policyNumber: a.no,
        customerId: customer.id,
        productType: "DEFERRED_ANNUITY",
        status: "TERMINATED",
        coverageStartDate: day("2020-01-10"),
        beneficiaries: {
          create: [
            { fullName: fatima!.fullName, relationship: "Spouse", shareBps: 6_000 },
            { fullName: "Yusuf Musa", relationship: "Child", shareBps: 4_000 },
          ],
        },
      },
    });
    const event = await prisma.annuityEvent.create({
      data: {
        id: randomUUID(),
        type: "ClaimRaised",
        policyId: policy.id,
        payload: { note: "Seeded; the real payload is not reproduced." },
        occurredAt: day(a.death),
      },
    });
    await prisma.deathSettlement.create({
      data: {
        policyId: policy.id,
        eventId: event.id,
        dateOfDeath: day(a.death),
        phase: "SAVING",
        contributionsMinor: a.fund - 60_000_000n,
        contributionsAfterDeathMinor: a.refund,
        fundValueMinor: a.fund,
        incomePaidMinor: 0n,
        incomeOwedMinor: 0n,
        incomeOverpaidMinor: 0n,
        paymentsInFlight: 0,
        detailsFetchedAt: day(a.death),
      },
    });
    policies[a.no] = policy.id;
    benefits[a.no] = a.fund + a.refund;
  }

  // One or more claims in every status, each with a history that follows the lifecycle.
  type Step = { to: ClaimStatus; at: string; by: string | null; reason?: string };
  const claimDefs: {
    ref: string;
    policy: string;
    claimant: typeof bello;
    officer?: typeof bello;
    death: string;
    steps: Step[];
  }[] = [
    {
      ref: "LC-2026-000101",
      policy: "LC-TL-100009",
      claimant: amaka!,
      death: "2026-11-20",
      steps: [{ to: "SUBMITTED", at: "2026-12-01T09:12:00Z", by: amaka!.id }],
    },
    {
      ref: "LC-2026-000102",
      policy: "LC-WL-100008",
      claimant: chidi!,
      death: "2026-11-28",
      steps: [{ to: "SUBMITTED", at: "2026-12-08T14:40:00Z", by: chidi!.id }],
    },
    {
      ref: "LC-2026-000095",
      policy: "LC-WL-100002",
      claimant: segun!,
      officer: bello,
      death: "2026-07-02",
      steps: [
        { to: "SUBMITTED", at: "2026-11-10T10:00:00Z", by: segun!.id },
        { to: "UNDER_REVIEW", at: "2026-11-11T08:30:00Z", by: admin.id },
      ],
    },
    {
      ref: "LC-2026-000090",
      policy: "LCA-DEMO-0001",
      claimant: fatima!,
      officer: eze,
      death: "2026-10-12",
      steps: [
        { to: "SUBMITTED", at: "2026-10-20T11:00:00Z", by: fatima!.id },
        { to: "UNDER_REVIEW", at: "2026-10-21T09:00:00Z", by: admin.id },
        {
          to: "MORE_INFO_NEEDED",
          at: "2026-10-23T15:20:00Z",
          by: eze.id,
          reason: "The death certificate scan is unreadable. Please upload a clearer copy.",
        },
      ],
    },
    {
      ref: "LC-2026-000080",
      policy: "LC-TL-100004",
      claimant: chidi!,
      officer: bello,
      death: "2026-09-02",
      steps: [
        { to: "SUBMITTED", at: "2026-09-10T08:00:00Z", by: chidi!.id },
        { to: "UNDER_REVIEW", at: "2026-09-11T10:00:00Z", by: admin.id },
        {
          to: "APPROVED",
          at: "2026-09-18T16:45:00Z",
          by: bello.id,
          reason: "Documents verified against registry.",
        },
      ],
    },
    {
      ref: "LC-2026-000070",
      policy: "LC-TL-100005",
      claimant: amaka!,
      death: "2026-08-15",
      steps: [
        { to: "SUBMITTED", at: "2026-08-20T12:00:00Z", by: amaka!.id },
        {
          to: "REJECTED",
          at: "2026-08-20T12:00:01Z",
          by: null,
          reason: "This policy is not active, so it does not cover a claim.",
        },
      ],
    },
    {
      ref: "LC-2026-000060",
      policy: "LC-WL-100002",
      claimant: segun!,
      officer: eze,
      death: "2026-07-01",
      steps: [
        { to: "SUBMITTED", at: "2026-07-05T09:00:00Z", by: segun!.id },
        { to: "UNDER_REVIEW", at: "2026-07-06T09:00:00Z", by: admin.id },
        {
          to: "REJECTED",
          at: "2026-07-14T11:00:00Z",
          by: eze.id,
          reason: "Date of death on the certificate does not match the claim.",
        },
      ],
    },
    {
      ref: "LC-2026-000050",
      policy: "LC-TL-100001",
      claimant: amaka!,
      officer: bello,
      death: "2026-06-01",
      steps: [
        { to: "SUBMITTED", at: "2026-06-05T09:00:00Z", by: amaka!.id },
        { to: "UNDER_REVIEW", at: "2026-06-06T09:00:00Z", by: admin.id },
        { to: "APPROVED", at: "2026-06-12T10:00:00Z", by: bello.id, reason: "All documents verified." },
        { to: "PAID", at: "2026-06-12T10:05:00Z", by: null, reason: "Payment provider confirmed payout." },
      ],
    },
    {
      ref: "LC-2026-000040",
      policy: "LCA-DEMO-0002",
      claimant: fatima!,
      officer: eze,
      death: "2026-04-10",
      steps: [
        { to: "SUBMITTED", at: "2026-04-15T09:00:00Z", by: fatima!.id },
        { to: "UNDER_REVIEW", at: "2026-04-16T09:00:00Z", by: admin.id },
        { to: "APPROVED", at: "2026-04-25T10:00:00Z", by: eze.id, reason: "All documents verified." },
        { to: "PAID", at: "2026-04-25T10:03:00Z", by: null, reason: "Payment provider confirmed payout." },
        { to: "CLOSED", at: "2026-05-02T09:00:00Z", by: admin.id, reason: "Settled." },
      ],
    },
  ];

  const staffRole = new Map<string, Role>(STAFF.map((s) => [u(s.email).id, s.role]));
  for (const c of claimDefs) {
    const last = c.steps[c.steps.length - 1]!;
    const decision = c.steps.find((s) => s.to === "APPROVED" || s.to === "REJECTED");
    const rejection = c.steps.find((s) => s.to === "REJECTED");
    // An approval means an officer confirmed who the claimant is.
    const confirmed = c.steps.some((x) => x.to === "APPROVED");
    const beneficiary = confirmed
      ? await prisma.beneficiary.findFirstOrThrow({
          where: { policyId: policies[c.policy]!, fullName: c.claimant.fullName },
        })
      : null;
    const amountMinor = beneficiary && (benefits[c.policy]! * BigInt(beneficiary.shareBps)) / 10_000n;
    const approved = c.steps.find((s) => s.to === "APPROVED");
    const paid = c.steps.find((s) => s.to === "PAID");
    const question = last.to === "MORE_INFO_NEEDED" ? last : null;
    const { id: claimId } = await prisma.claim.create({
      data: {
        reference: c.ref,
        policyNumberSubmitted: c.policy,
        policyId: policies[c.policy]!,
        beneficiaryId: beneficiary?.id ?? null,
        approvedAmountMinor: amountMinor,
        // The claim still at Approved shows a payment that failed and can be tried again.
        payout:
          amountMinor && approved
            ? {
                create: {
                  policyId: policies[c.policy]!,
                  amountMinor,
                  currency: "NGN",
                  idempotencyKey: `seed-${c.ref}`,
                  attempts: 1,
                  createdAt: at(approved.at),
                  ...(paid
                    ? { status: "SUCCEEDED", confirmedAt: at(paid.at) }
                    : {
                        status: "FAILED",
                        lastError: "The payment provider refused the payment (account_closed).",
                      }),
                },
              }
            : undefined,
        infoRequests: question
          ? {
              create: { requestedById: c.officer!.id, message: question.reason!, createdAt: at(question.at) },
            }
          : undefined,
        claimantId: c.claimant.id,
        assignedOfficerId: c.officer?.id ?? null,
        assignedAt: c.officer ? at(c.steps[1]?.at ?? c.steps[0]!.at) : null,
        status: last.to,
        dateOfDeath: day(c.death),
        submittedAt: at(c.steps[0]!.at),
        decidedAt: decision ? at(decision.at) : null,
        rejectionReason: rejection?.reason ?? null,
        version: c.steps.length - 1,
        statusHistory: {
          create: c.steps.map((s, i) => ({
            fromStatus: i === 0 ? null : c.steps[i - 1]!.to,
            toStatus: s.to,
            changedById: s.by,
            reason: s.reason ?? null,
            changedAt: at(s.at),
          })),
        },
      },
    });

    for (const [i, step] of c.steps.entries()) {
      const createdAt = at(step.at);
      await prisma.notification.create({
        data: {
          userId: c.claimant.id,
          claimId,
          type: step.to,
          ...notificationFor(step.to, step.reason ?? null),
          createdAt,
          // Only the latest news is still unread.
          readAt: i < c.steps.length - 1 ? createdAt : null,
        },
      });
      const system = step.to === "PAID" ? "SYSTEM:payment-webhook" : "SYSTEM:coverage-check";
      const actor = {
        actorId: step.by,
        actorRole: staffRole.get(step.by ?? "") ?? (step.by ? "CLAIMANT" : system),
      };
      const entry = { ...actor, entityType: "claim", entityId: claimId, createdAt };
      const from = c.steps[i - 1]?.to;
      await prisma.auditLog.create({
        data: from
          ? { ...entry, action: "claim.status_changed", before: { status: from }, after: { status: step.to } }
          : { ...entry, action: "claim.filed", after: { status: step.to } },
      });
      if (from === "SUBMITTED" && c.officer) {
        await prisma.auditLog.create({
          data: {
            ...entry,
            action: "claim.assigned",
            before: { officerId: null },
            after: { officerId: c.officer.id },
          },
        });
      }
    }
  }

  console.log(
    `Seeded ${STAFF.length + CLAIMANTS.length} users, ${Object.keys(policies).length} policies, ${claimDefs.length} claims.`,
  );
  console.log("Sign in with any seeded email and SEED_USER_PASSWORD, e.g. admin@lifecore.test.");
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
