# LifeCore Claims

[![CI](https://github.com/phil009/claims-processing-system/actions/workflows/ci.yml/badge.svg)](https://github.com/phil009/claims-processing-system/actions/workflows/ci.yml)

A life insurance claims system. A beneficiary files a claim online, an administrator assigns it, a claims
officer reviews and decides it, and the approved amount is paid exactly once.

This is a portfolio project. LifeCore is a fictional insurer, every person and policy is invented, and no
money moves.

**System design:** [FigJam board](https://www.figma.com/board/duCre2mhKLOcKywLQ63lld)

![An officer's view of a paid claim: documents, settlement figures, beneficiaries, payment and history](docs/officer-claim.png)

## What it does

| Role           | Can do                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| Claimant       | File a claim with a death certificate and ID, follow its progress, send documents an officer asks for |
| Claims officer | Review the claims assigned to them, confirm the beneficiary, ask for information, approve or reject   |
| Administrator  | Assign claims, see each officer's workload, read the audit log and metrics                            |

- Claims on a policy that is missing, inactive or does not cover the death are rejected at once, with a reason.
- Claimants are notified at every change of status, in the app and optionally by email.
- It works with a sister app, a deferred annuity platform, which reports deaths through a signed webhook.

## Where to look first

| To see                                      | Open                                                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Every rule about how a claim moves          | [`claim-state-machine.ts`](src/server/domain/claim-state-machine.ts)                                           |
| How a claim is paid exactly once            | [`payout.service.ts`](src/server/services/payout.service.ts) and [its tests](tests/integration/payout.test.ts) |
| How officers are kept to their own claims   | [`access-policy.ts`](src/server/domain/access-policy.ts)                                                       |
| One claim from filing to Paid, in a browser | [`claim-happy-path.spec.ts`](tests/e2e/claim-happy-path.spec.ts)                                               |

## Architecture

Next.js (App Router) and strict TypeScript, PostgreSQL with Prisma, Supabase for sign-in and file storage,
Zod, and Tailwind.

```mermaid
flowchart TD
  UI[Pages and forms] --> Routes
  Annuity[Annuity platform] -- signed webhook --> Routes
  Provider[Payment provider, mock] -- signed webhook --> Routes
  Routes["Route handlers<br/>signature or session, role, validation"] --> Services
  UI -- server-rendered reads --> Services
  Services["Services<br/>use cases, transactions"] --> Domain["Domain<br/>pure rules: states, cover, benefit"]
  Services --> Repos[Repositories]
  Repos --> DB[(PostgreSQL)]
  Services -- interfaces --> Outside["Payments, file storage,<br/>annuity lookup, email"]
```

- **Route handlers hold no business rules.** They check the caller and the input, then call a service.
- **The domain folder has no framework or database code**, so its rules are tested on their own.
- **Everything outside the app sits behind an interface.** `container.ts` connects the real ones; tests
  connect fakes.

### The life of a claim

```mermaid
stateDiagram-v2
  [*] --> Submitted
  Submitted --> UnderReview: admin assigns
  Submitted --> Rejected: policy does not cover it
  UnderReview --> MoreInfoNeeded: officer asks
  MoreInfoNeeded --> UnderReview: claimant answers
  UnderReview --> Approved: officer
  UnderReview --> Rejected: officer
  Approved --> Paid: payment webhook only
  Paid --> Closed
  Rejected --> Closed
```

One function, [`transitionClaim`](src/server/services/claim-transition.ts), makes every change. It writes the
status, its history, the audit entry and the notification in one transaction, so they cannot disagree.

### Paying exactly once

1. The payout and its idempotency key are saved with the approval, before the provider is called.
2. No answer from the provider means "unknown", not "failed". Every retry sends the same key, so the provider
   pays once.
3. Only the provider's signed webhook settles a payout. A new key is made only after it reports a failure.

The database backs this up: a claim can have one payout, and a beneficiary one live claim.

## Run it locally

You need Node 22 or later, pnpm 10 and Docker.

```bash
pnpm install
pnpm supabase:start         # sign-in, file storage and Postgres
cp .env.example .env        # then fill it in, see below
pnpm db:deploy              # create the tables
pnpm db:seed                # fictional people, policies and claims
pnpm dev                    # http://localhost:3001
```

In `.env`, set:

- the two Supabase keys, printed by `pnpm supabase status`
- `SEED_USER_PASSWORD`, a password for the demo accounts
- `PAYMENT_WEBHOOK_SECRET`, 32 or more characters. Without it, no claim can become Paid.

Then sign in with that password:

| Role           | Email                         |
| -------------- | ----------------------------- |
| Administrator  | `admin@lifecore.test`         |
| Claims officer | `officer.bello@lifecore.test` |
| Claims officer | `officer.eze@lifecore.test`   |
| Claimant       | `fatima.musa@example.test`    |

**To try the whole flow,** file a claim as Fatima on policy `LC-TL-100010`, assign it as the administrator,
then approve it as the officer you chose.

### Options

<details>
<summary>Make the payment provider time out or fail</summary>

`MOCK_PAYMENT_MODE` chooses what the pretend provider does:

| Mode                     | What happens                                                      |
| ------------------------ | ----------------------------------------------------------------- |
| `timeout-once` (default) | It pays but loses its first answer. The retry does not pay again. |
| `normal`                 | It accepts, then confirms by webhook.                             |
| `fail`                   | It accepts, then reports a failure, which staff can try again.    |

</details>

<details>
<summary>Send email</summary>

Set `RESEND_API_KEY`. Resend's shared sender delivers only to your own address, so sign up in the app with
that one. Without a key, notifications appear in the app only.

</details>

<details>
<summary>Connect the annuity platform</summary>

Open the annuity platform at `http://127.0.0.1:3000` and this app at `http://localhost:3001`. Use those exact
hostnames: browsers share cookies across ports, so on one hostname signing in to one app can sign you out of
the other.

- `ANNUITY_WEBHOOK_SECRET` signs the events it sends to `POST /api/webhooks/annuity`. Set the same value in
  both apps.
- `CLAIMS_API_SECRET` lets this app look up names there. It must be a different value.

If a name lookup fails, the officer can retry it from the claim page. The tests use fixtures, so they do not
need the annuity platform.

</details>

## Hosting

The app runs on Vercel with its own Supabase project. It never shares a database with the annuity platform.

**The database connection is always verified.** A database on this machine needs no TLS. Any other must
present a certificate signed by `DATABASE_CA_CERT`, which holds the certificate's text, downloaded from the
Supabase dashboard. TLS options in `DATABASE_URL` (such as `sslmode`) are refused, because the driver would
let them switch verification off.

**Vercel deploys but does not migrate.** Put the hosted values in `.env.hosted` (git ignores it), then:

```bash
pnpm db:deploy:hosted       # DIRECT_URL: session pooler, port 5432, nothing after the database name
pnpm db:seed:hosted         # needs SEED_TARGET=hosted and SEED_PROJECT_REF, see below
```

The seed empties every table. On a hosted project it runs only when `SEED_TARGET=hosted` is set and
`SEED_PROJECT_REF` names the project that both `DATABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL` belong to.

**Name lookups are rationed.** Every event from the annuity platform starts a lookup run. Only one runs
at a time, across all server instances. A run stops at the first failure, and each policy that fails waits
longer before its next try: from a minute to at most six hours. Staff can retry a claim's lookup at any time.

## Tests

| Kind        | Covers                                                                  | Command                                    |
| ----------- | ----------------------------------------------------------------------- | ------------------------------------------ |
| Unit        | Rules with no database: states, cover, benefit, signatures, file checks | `pnpm test`                                |
| Integration | The real routes, services and SQL against a throwaway Postgres          | `pnpm db:test:up`, `pnpm test:integration` |
| End to end  | One claim from filing to Paid, in a browser                             | `pnpm build`, `pnpm test:e2e`              |

Most of the weight is on integration tests, because the costly mistakes here are about access, transactions and
two things happening at once, and fakes would hide those. Only sign-in and outside services are replaced.
The state machine and payouts were written test first.

`pnpm test:e2e` **resets the local demo data**. It needs a browser: run `pnpm exec playwright install chromium`
once, or set `PLAYWRIGHT_CHANNEL` to `msedge` or `chrome` to use one you have.

GitHub Actions runs all of this, with formatting, lint, type checks and the build, on every pull request.

## Security decisions

- **Access is part of the query.** An officer's query only ever asks for their own claims, so a forgotten check
  cannot leak one. A claim outside someone's reach answers 404, the same as one that does not exist.
- **Two people are needed to pay.** Administrators assign claims but cannot approve them.
- **Documents are private.** Files are checked by content, not name, and limited to 5 MB. Staff open them
  through links that last 60 seconds, and each one is recorded.
- **Webhooks are checked before they are read.** The signature covers the raw body and a timestamp, which
  expires after five minutes.
- **A matching name is not proof.** The officer must confirm the beneficiary against their ID before approving.
  Claimants never see who else is on the policy.
- **The audit log cannot be edited.** The database refuses changes and deletions, so entries hold ids and not
  names.
- **Logs hold ids, not personal data,** and known sensitive fields are removed as a safety net.
- **Every input is validated** on the server, and unexpected fields are refused or dropped.

## Known limits

- **There is no deployment pipeline.** CI checks every pull request; Vercel deploys `main`, and migrations
  are run by hand.
- **No bank details are collected.** A real system would collect and verify the beneficiary's account.
- **There is no scheduler.** Unsent payments and emails go out with the next change, or when staff retry a
  payment.
- **The content security policy allows inline scripts,** which Next.js needs unless each request has a nonce.
- **Uploads are not scanned for viruses.**
