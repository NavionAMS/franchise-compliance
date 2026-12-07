# Franchise COI Compliance System

A web application that lets franchisors monitor whether every franchisee carries the insurance their franchise agreement (FDD) requires. Franchisees upload certificates and endorsements, the system reads them automatically, checks them against the franchisor's requirements, and sends deficiency notices and expiration reminders.

Sold to franchisors as a product, and included free for the brokerage's franchise insurance clients.

The full spec and decisions live in the project's idea workbook (Claude Doc).

## Roles

| Role | Can do |
| --- | --- |
| Brokerage admin | Set up franchisors and franchisees, help with requirement profiles, oversee the system (no certificate entry or review) |
| Franchisor | Build requirement profiles, review uncertain readings (accept or request re-upload), approve / edit / dismiss deficiencies, view compliance and expirations |
| Franchisee | Upload certificates and endorsements, see own deficiencies, receive expiration reminders |

## Key rules

- Certificates and endorsements enter the system **only by franchisee upload**, as issued by their agent or carrier. No manual entry.
- The system reads every upload automatically. Uncertain readings go to the franchisor, who can only accept a reading or ask for a clearer or correct copy.
- Requirements apply franchise-wide by default. A rule for a specific location, brand or franchisee size **replaces** the franchise-wide rule, and both franchisor and franchisee are notified.
- Required endorsements (additional insured, waiver of subrogation, etc.) are part of the requirements and the deficiency checks.
- Deficiency lists go to franchisor and franchisee as soon as they are found. Franchisor can approve, edit or dismiss each item; the franchisee gets the updated list automatically.
- Expiration reminders go to the franchisee only, at 90, 60, 30 and 10 days and on the expiration date. If a policy lapses, the franchisor is notified.
- Franchisors get a monthly expiration list.

## Notifications

| Notice | Sent to | When |
| --- | --- | --- |
| Certificate uploaded | Franchisor | On each upload, with the compliance result |
| Review needed | Franchisor | When a certificate or endorsement can't be read with confidence |
| Re-upload request | Franchisee | When the franchisor asks for a clearer or correct copy |
| Deficiency list | Franchisor and franchisee | As soon as deficiencies are found |
| Updated deficiency list | Franchisee | When the franchisor approves, edits or dismisses a deficiency |
| Specific rule applied | Franchisor and franchisee | When a location, brand or size rule replaces the franchise-wide rule |
| Expiration reminder | Franchisee only | 90, 60, 30, 10 days before, and on the expiration date |
| Lapse notice | Franchisor | When a policy expires with no renewal uploaded |
| Monthly expiration list | Franchisor | Once a month |

## Stack

TypeScript (Next.js), PostgreSQL with Drizzle ORM, encrypted file storage for PDFs, Claude API for reading certificates and endorsements, a transactional email service, a daily background job for reminders, role-based logins. Each franchisor is a separate tenant; all changes go to an audit log.

## Build order

1. Foundation: project setup, database, logins and roles, franchisor tenants, audit log
2. Franchisors and franchisees: admin setup screens, user invites
3. Requirement builder: franchise-wide profile, location / brand / size rules, required endorsements
4. Upload and reading: franchisee upload, automatic reading, franchisor review of uncertain readings
5. Compliance engine: rule selection, checks, deficiency lists, approve / edit / dismiss
6. Notifications: all emails above, daily reminder job, monthly list
7. Dashboards: franchisor compliance and expiration views, brokerage admin overview
8. Pilot: Filta Environmental Kitchen Solutions and Earthwise Pet

Later phases: help pulling requirements out of an FDD, agent logins, franchisor branding and self-service sign-up.

## Status

**Step 1 (foundation) is done:** database schema, email/password logins, three roles, franchisor tenants (each franchisor and franchisee sees only its own data), and an append-only audit log. The dashboard is a placeholder that shows each user the franchisees they're allowed to see.

**Step 2 (setup screens) is done:**

- Brokerage admins add franchisors, franchisees (with the email used for reminders) and locations, and can deactivate a franchisee. Deactivating a franchisee also signs out and blocks its users.
- Users join by invite only. Brokerage admins can invite anyone; franchisor users can invite colleagues and users for their own franchisees; franchisees can't invite. An invite is a one-time sign-up link, valid 7 days, that can be revoked. Until email sending is built (step 6), the link is shown on screen to copy and send.
- Users can be deactivated and reactivated by whoever could have invited them.
- Every change is recorded in the audit log.

**Step 3 (requirement builder) is done:**

- Each franchisor has a franchise-wide requirement set (FDD source and date, required certificate holder, notes) plus any number of specific rule sets for a brand, a franchisee size or a single location.
- A set lists required coverages with minimum limits (or statutory), and required endorsements (additional insured, waiver of subrogation, etc.) with the wording or named party.
- A specific set replaces the franchise-wide rule for each coverage or endorsement it lists, and can also mark something "not required here". When several specific sets list the same item: location beats brand, brand beats size.
- Franchisors define their brands and franchisee sizes; brokerage admins and franchisors assign a brand to each location and a size to each franchisee.
- The franchisee page shows, per location, the requirements that apply and where each rule comes from. Franchisees see this too.
- Only franchisor users edit requirements; brokerage admins see them read-only.
- Rule resolution lives in `src/lib/requirements.ts` and is unit tested; step 5's compliance engine uses the same function.

**Step 4 (upload and reading) is done:**

- Franchisees upload a certificate plus any endorsements (PDF, PNG or JPEG, 10 MB each, 25 MB total) and tick which locations it covers. Only franchisee users can upload; no one can type in or change a certificate value.
- Files are checked by their contents (a renamed file is refused), stored encrypted (AES-256-GCM), and opened only by the franchisee, its franchisor and brokerage admins.
- Each document is read in the background by Claude (`src/lib/reading/claude.ts`), which returns every value with a confidence score in a fixed format that's checked before use.
- Readings below the confidence threshold (default 85%), required values that weren't found, and documents that couldn't be read send the upload to the franchisor's **Review queue**. Otherwise it's accepted automatically.
- On the review page the franchisor sees every reading beside a link to the document. To accept, they must tick each uncertain reading; or they ask the franchisee for a clearer or correct copy, with a note the franchisee sees. An unreadable document can only be sent back.
- For development without an API key, `READER=sample` returns fake readings (blocked in production unless `ALLOW_SAMPLE_READER=true`).

**Step 5 (compliance engine) is done:**

- For each location, the engine (`src/lib/compliance.ts`, unit tested) compares the accepted certificates and endorsements with the requirements that apply. It flags: no accepted certificate; a required coverage missing; a policy expired or not yet in force; statutory limits not marked; a limit not shown or below the minimum; the wrong certificate holder; a required endorsement not uploaded (or on a different policy).
- Limit names are matched however they're printed ("EACH OCCURRENCE", "Per occurrence"...). Employers liability is read from the workers comp row, as on ACORD 25. When several accepted uploads show the same coverage, the latest-expiring policy counts. For general liability, the GL limit plus an in-force umbrella/excess limit together must meet the requirement (umbrella each-occurrence for occurrence limits, umbrella aggregate for aggregate limits). For automobile liability the same applies when the franchisor ticks "an umbrella / excess policy may count toward these limits" on the requirement; franchisees see this in the requirements that apply to them.
- Deficiencies are stored and kept up to date: a re-check adds new ones as Open, marks fixed ones Resolved, and keeps the franchisor's decisions. Re-checks run automatically after an upload is accepted, after any requirement change, and after a location, brand or size change; staff and franchisors can also click "Re-check now".
- The franchisor can approve a deficiency, edit its wording (then approved), dismiss it with a reason, or reopen a dismissed one. A dismissed deficiency that's still found comes back as Open when a newer certificate is accepted. The franchisee sees open and approved deficiencies (in the franchisor's wording when edited), not dismissed ones.
- The franchisor's franchisee list shows each franchisee's count of open deficiencies.

**Step 6 (automatic emails) is done:**

| Email | To | When |
| --- | --- | --- |
| Certificate uploaded (with compliance result) | Franchisor | After an upload is read and accepted automatically |
| Review needed | Franchisor | When readings are uncertain or a document can't be read |
| Re-upload request | Franchisee | When the franchisor asks for a clearer or correct copy |
| Deficiency list | Franchisee and franchisor | As soon as new deficiencies are found (after an upload, the franchisor's list is in the upload email) |
| Updated deficiency list | Franchisee | After the franchisor approves, edits, dismisses or reopens; waits 10 minutes so a run of decisions sends one email |
| Specific rule applied | Franchisee and franchisor | When a location, brand or size rule starts replacing franchise-wide rules for a location |
| Expiration reminder | Franchisee only | 90, 60, 30 and 10 days before, and on the day; each once; stops when a renewal is uploaded |
| Lapse notice | Franchisor | The day after a required policy expires with no renewal |
| Monthly expiration list | Franchisor | First daily run of each month: coverage expiring through the end of next month, plus lapsed coverage |

- Franchisee emails go to the franchisee's reminder email and its active users; franchisor emails go to the franchisor's active users.
- Every email is written to an outbox first (`emails` table) and then sent by SMTP; failures are retried with back-off. Brokerage admins and franchisors can read them on the **Emails** page.
- Scheduling: call `POST /api/jobs/daily` once a day and `POST /api/jobs/frequent` every 5 minutes, with header `Authorization: Bearer <JOB_SECRET>`. Both are safe to repeat: nothing is sent twice. Any scheduler works (cron with curl, your host's scheduled jobs, etc.).

**Franchisor coverage lines:** besides the standard list, a franchisor can add its own coverage lines (e.g. Food Contamination) with other names they may be printed under, then require them in any rule set. The reader is told about them, and the compliance check recognizes them. Built-in coverages also recognize common alternate names (E&O for Professional Liability, CGL, Excess, etc.).

**Step 7 (dashboards) is done:**

- **Franchisor dashboard** (their home page): headline numbers (active franchisees, compliant, needing attention, uploads waiting for review, policies expiring in 30 days, lapsed), a franchisee list with status, open deficiencies, next expiration and last upload that can be filtered (needs attention / compliant / set-up incomplete) and searched, policies expiring in the next 90 days, lapsed policies, and a CSV download (one row per location).
- **Brokerage overview** (admin home page): totals across franchisors, one row per franchisor (compliant %, needing attention, set-up incomplete, waiting for review, expiring in 30 days, lapsed), recent activity. Each franchisor opens to its dashboard as the franchisor sees it.
- **Franchisee home page**: overall status, what needs attention (deficiencies in the franchisor's wording, lapsed policies, a re-upload request), what's coming up, and a link to upload.
- A franchisee's status is its least compliant location's: No certificate, Not compliant, Not checked yet, No requirements set, or Compliant (`src/lib/status.ts`, unit tested).

Two-factor login is planned but not built yet.

## Running it locally

Needs Node.js 20+ and PostgreSQL 14+. To read certificates you also need an Anthropic API key (`ANTHROPIC_API_KEY` in `.env`), and `FILE_ENCRYPTION_KEY` must be set (see `.env.example`).

```bash
npm install
cp .env.example .env          # then set DATABASE_URL, SESSION_SECRET, SEED_PASSWORD
npm run db:migrate            # creates the tables
npm run db:seed               # dummy franchisors, franchisees and users
npm run dev                   # http://localhost:3000
```

Dummy logins (password = `SEED_PASSWORD`): `admin@example.com` (brokerage admin), `alpha@example.com` and `beta@example.com` (two separate franchisors), `owner101@example.com` (a franchisee of Alpha).

Other commands: `npm test` (permission and tenant rules), `npm run typecheck`, `npm run build`, `npm run db:generate` (new migration after a schema change).

## Project layout

```
src/db/schema.ts          database tables
drizzle/                  SQL migrations
src/lib/permissions.ts    roles, capabilities, tenant rules (unit tested)
src/lib/scope.ts          tenant rules as database filters
src/lib/requirements.ts   which requirements apply to a location (unit tested)
src/lib/coverage.ts       coverage, limit and endorsement names; dollar parsing
src/lib/requirement-actions.ts  requirement builder form actions
src/lib/upload-actions.ts upload, accept readings, request re-upload
src/lib/compliance.ts     compliance checks (unit tested)
src/lib/compliance-db.ts  re-checks and deficiency records
src/lib/compliance-actions.ts  approve / edit / dismiss / reopen, re-check now
src/lib/email/            email wording (unit tested), outbox and sending, who gets what
src/lib/jobs.ts           daily job: re-checks, reminders, lapse notices, monthly list
src/lib/dashboard.ts      dashboard numbers per franchisor
src/lib/status.ts         location / franchisee compliance status (unit tested)
src/app/api/jobs/         scheduled job endpoints
src/lib/reading/          certificate/endorsement reading, confidence rules (unit tested)
src/lib/storage.ts        encrypted file storage
src/lib/file-check.ts     upload type/size checks (unit tested)
src/app/files/[id]        opens a stored document for people allowed to see it
src/lib/auth.ts           login, logout, current user, page guards
src/lib/session-token.ts  signed session cookies
src/lib/audit.ts          audit log writer
src/middleware.ts         sends signed-out visitors to /login
src/lib/actions.ts        form actions (add franchisor, invite user, ...)
src/lib/invites.ts        invite links: create, accept
src/components/           shared form and people/invite list
src/app/(app)/            signed-in pages: dashboard, franchisors, franchisees, brokerage team
src/app/login, invite/    signed-out pages
scripts/seed.ts           dummy data
```
