# Pulse API

NestJS API in front of the Supabase backend for the NRS TWG Initiative Tracker.
See the root `CLAUDE.md` for full project context.

## Setup

```bash
npm install
cp .env.example .env   # then fill in SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
npm run start:dev
```

- API: http://localhost:3000
- Swagger UI: http://localhost:3000/api/docs
- Static OpenAPI contract: `backend/openapi.json` — rewritten on every boot,
  and regenerable without credentials or a free port via `npm run openapi`.
  Run it after any DTO/route change; a stale spec is a bug, not a nitpick.

## Local database (Docker) — don't develop against the real project

The Supabase CLI runs the full stack (Postgres, Auth, PostgREST, Studio, a
mail catcher) in Docker. `supabase/migrations/` holds symlinks to
`db/*.sql`, so the local schema is built from the same files as production.
When you add a migration in `db/`, symlink it there too.

```bash
# Docker Desktop must be running
npm run db:start          # first run pulls images; applies every db/0*.sql migration
npm run dev:seed-users    # approved admin + lead
npm run start:dev
```

Point `backend/.env` at the local stack (the keys are the CLI's public demo
keys; `npx supabase status` prints them again):

```
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_ANON_KEY=<ANON_KEY from supabase status>
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY from supabase status>
```

| Dev login                 | Role              | Password             |
| ------------------------- | ----------------- | -------------------- |
| `dev.admin@nrs.gov.ng`    | admin             | `pulse-dev-password` |
| `dev.lead@nrs.gov.ng`     | workstream_lead (Research & Statistics) | `pulse-dev-password` |

The seed script refuses to run unless `SUPABASE_URL` is localhost.

- Studio (table browser/SQL editor): http://127.0.0.1:54323
- Mailpit (password-reset emails land here): http://127.0.0.1:54324
- `npm run db:reset` wipes the DB, reapplies every migration and reseeds users
- `npm run db:stop` stops the containers (data persists until a reset)

## Accounts: sign-up, approval, and the Users section

Run `db/005_user_accounts.sql` in the Supabase SQL editor (after 001-004).

How the pieces fit:

- **Sign-up** (`POST /auth/signup`) accepts only `@nrs.gov.ng` addresses and
  creates the account as `status = 'pending'`. No session is returned, and
  `signIn`/`verifyToken` refuse pending and rejected accounts — checked on
  *every* request, so revoking access takes effect immediately rather than
  when a token happens to expire.
- **Approval** is an admin's decision, and so are the role and workstream:
  sign-up never lets anyone pick their own privileges. Every admin gets a
  `notifications` row when a request arrives, so one can't sit unseen.
- **Password reset** (`POST /auth/forgot-password`) deliberately 404s for an
  address with no Pulse account instead of silently succeeding. It needs
  Supabase SMTP to actually deliver; where that isn't configured,
  `POST /admin/users/:id/reset-link` generates a one-time link for the admin
  to hand over directly.
- **The Users section** needs an approved session with the `admin` role. (It
  used to also need a separate access code; that was removed as unnecessary
  friction.)

## Layout

- `src/supabase/` — `SupabaseService`, the only place `createClient` is called.
  Exposes an anon client (unauthenticated flows), a per-request client scoped
  to the caller's JWT (RLS-enforced — use this for everything user-facing),
  and a service-role client (admin-only, bypasses RLS).
- `src/types/database.ts` — copy of `../db/types.ts`. Keep in sync; regenerate
  both from the live schema with `supabase gen types typescript` once a
  project ref is available.
- `src/config/env.validation.ts` — fails fast on boot if Supabase env vars
  are missing, rather than invoking Supabase with placeholder values.
- `src/auth/` — `AuthService` is the single seam over Supabase Auth (see
  CLAUDE.md on the eventual Entra ID swap). `nrs-email.ts` holds the
  `@nrs.gov.ng` rule, applied to sign-up and password reset but not to
  sign-in, so profiles that predate the rule keep working.
- `src/users/` — the admin-only Users section.
- `src/notifications/` — per-recipient feed; rows are written service-role
  side only, so nobody can forge one.
- `src/openapi.ts` — one definition of the OpenAPI document, used by both
  `main.ts` and `scripts/generate-openapi.ts`.
