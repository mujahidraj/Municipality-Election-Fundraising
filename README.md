# Transparent Election Fund (BN / EN)

A mobile-first, bilingual (বাংলা & English) transparent fundraising platform for a municipal election candidate. Every contribution is **manually verified** before it appears in the public ledger or counts toward the live total.

**Stack:** Next.js 15 (App Router, TS) · Tailwind CSS v4 · Supabase Postgres + **Prisma** · Supabase Auth · Resend · html-to-image · ExcelJS

---

## Quick start

```bash
npm install
cp .env.local.example .env.local      # fill in values
npm run db:deploy                     # apply migrations (or db:migrate in dev)
npm run db:seed                       # default CampaignSettings
npm run admin:create -- you@example.com "StrongPassword"   # create admin login
npm run dev                           # http://localhost:3000
```

Admin panel: **/admin** (only emails in `ADMIN_EMAILS` are allowed).

## Scripts

| Script | Purpose |
|---|---|
| `db:migrate` | `prisma migrate dev` using `.env.local` |
| `db:deploy` | `prisma migrate deploy` (production) |
| `db:seed` | Seed default `CampaignSettings` (id = 1) |
| `db:studio` | Prisma Studio |
| `admin:create` | Create a Supabase Auth user (email confirmed) via the secret key |

## Features

**Public (`/`)**
- Candidate hero (editable BN/EN), trust statement
- Live dashboard: total verified fund, verified contribution count, optional target bar, last-updated time
- Step 1: bKash / Nagad / Bank cards with one-click Copy + toast
- Step 2: proof form (Zod-validated, honeypot, fill-time trap, per-IP rate limit, case-insensitive duplicate TrxID block)
- Public ledger (APPROVED only) with masked TrxID (`8A7***9K2`), anonymous aliases (`শুভাকাঙ্ক্ষী #12` / `Well-Wisher #12`), search by name / last-4 TrxID / `#seq`
- Digital Thank-You Card (1080×1080 PNG, name only)

**Admin (`/admin`)**
- Pending queue with full unmasked details; Approve (Prisma transaction → sequential `anonymousSeq`, `verifiedAt`, `verifiedBy`, then Resend receipt) / Reject
- Manual cash entry (saved APPROVED immediately)
- Ledger view + CSV (UTF-8 BOM, Excel-safe) / XLSX export
- Campaign settings (candidate info BN/EN, photo URL, payment accounts, target)

## Privacy & security

- All public queries live in `src/lib/public-data.ts` and use explicit Prisma `select`. `senderAccount`, `donorEmail` and the raw `trxId` are never sent to the browser. TrxIDs are masked server-side; anonymous donors' names are replaced server-side.
- Only `APPROVED` rows are counted or listed.
- `/admin/*` is gated by middleware **and** re-checked (`getUser()` + `ADMIN_EMAILS`) in every admin page, Server Action and the export route.
- Migration `enable_rls` enables Row Level Security (no policies) and revokes `anon`/`authenticated` grants, so Supabase's auto-generated REST API cannot read the tables with the publishable key. Prisma connects as `postgres` and is unaffected.
- TrxIDs are stored uppercased → the `@unique` constraint is effectively case-insensitive.
- The rate limiter is in-memory (per instance). For multi-instance/serverless production, swap it for Upstash Redis or similar.

## Email receipts (Resend)

Set `RESEND_API_KEY`. Without a verified domain, Resend only delivers from `onboarding@resend.dev` to your own Resend account email. Verify a domain and set `RESEND_FROM_EMAIL` (e.g. `Campaign <receipts@yourdomain.com>`) to email real donors. Without a key, approvals still work and receipts are skipped.

## Deploying (Vercel, free tier)

1. Push to GitHub, import into Vercel.
2. Add all env vars from `.env.local.example` (set `NEXT_PUBLIC_SITE_URL` to your domain).
3. Build command: `npm run build` (runs `prisma generate`). Run `npm run db:deploy` once against production.
