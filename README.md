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

## Proposed stack

TypeScript (Next.js), PostgreSQL, encrypted file storage for PDFs, Claude API for reading certificates and endorsements, a transactional email service, a daily background job for reminders, role-based logins. Each franchisor is a separate tenant; all changes go to an audit log.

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
