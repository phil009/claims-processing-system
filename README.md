# LifeCore Claims

Life insurance claims processing: a portfolio project with a fictional insurer and fictional data.

> Work in progress. The full README (architecture, test strategy, security decisions, and the link to
> the FigJam system design) is written in Phase 6.

## Run it locally

Prerequisites: Node 22+, pnpm 10, Docker.

```bash
pnpm install
pnpm supabase:start                # local Supabase (auth, storage, Postgres on :55322)
cp .env.example .env               # then paste the keys printed by `pnpm supabase status`
pnpm db:deploy                     # apply Prisma migrations
pnpm db:seed                       # fictional users, policies and claims
pnpm dev                           # http://localhost:3001
```

Seeded sign-ins (password = `SEED_USER_PASSWORD` from your `.env`):

| Role           | Email                         |
| -------------- | ----------------------------- |
| Admin          | `admin@lifecore.test`         |
| Claims officer | `officer.bello@lifecore.test` |
| Claims officer | `officer.eze@lifecore.test`   |
| Claimant       | `amaka.nwosu@example.test`    |

### With the annuity platform

The sister app, the annuity platform, reports deaths to this one. Open it at `http://127.0.0.1:3000` and
this app at `http://localhost:3001`. Use those exact hostnames: browsers share cookies across ports, so
on one hostname signing in to one app can sign you out of the other.

- `ANNUITY_WEBHOOK_SECRET` signs the events it sends to `POST /api/webhooks/annuity`. Set the same value
  in both apps.
- `CLAIMS_API_SECRET` lets this app look up names there. It must be a different value.

If a name lookup fails, the officer can retry it from the claim page ("Get the names").

Everything here is built and tested against fixtures (`tests/fixtures/annuity-events.ts`), so the annuity
platform does not need to be running.

### Payments

The payment provider is a mock: no money moves. Set `PAYMENT_WEBHOOK_SECRET` (32+ characters), or no claim
can become Paid. `MOCK_PAYMENT_MODE` chooses what it does:

| Mode                     | What happens                                                      |
| ------------------------ | ----------------------------------------------------------------- |
| `timeout-once` (default) | It pays but loses its first answer. The retry does not pay again. |
| `normal`                 | It accepts, then confirms by webhook.                             |
| `fail`                   | It accepts, then reports a failure, which staff can try again.    |

### Email

Claimants always get notifications in the app. To email them too, set `RESEND_API_KEY`. Resend's shared
sender delivers only to your own address, so sign up with that one to try it.

## Tests

```bash
pnpm test                 # unit tests (no database)
pnpm db:test:up           # disposable Postgres for integration tests (port 54333)
pnpm test:integration     # route handlers, services and repositories against real Postgres
pnpm lint && pnpm typecheck && pnpm build
```
