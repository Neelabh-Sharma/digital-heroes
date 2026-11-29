# Architecture

## System overview

```
            Browser (React 18 + Vite SPA, Vercel)
              │  same-origin /api/* (Vercel rewrite)        Stripe Checkout (hosted)
              ▼                                                   │
   ┌─────────────────────────── Express 5 API (Render) ───────────┼─────────────┐
   │ helmet · CORS allow-list · rate limits · JWT auth · Zod      │ webhook     │
   │ routes/ → controllers/ → services/ (business logic) → models/ ▼ (raw body) │
   │                                                                            │
   │  pricing  designs  uploads  orders  payments  proofs  pipeline            │
   │  render engine (opentype.js → SVG → sharp PNG / pdf-lib PDF)               │
   │  production files · CSV merge worker (jobs/) · invoices · reports          │
   └───────┬────────────────────────────────┬───────────────────────────────────┘
           │ Mongoose                        │ service-role key (server only)
           ▼                                 ▼
   MongoDB Atlas (all business data)   Supabase Storage (private buckets:
                                        artwork, designs, proofs, production,
                                        invoices, csv) – signed URLs only
```

* **MERN**: MongoDB Atlas is the system of record (users, catalogue, designs, orders, proofs, jobs, audit).
  Supabase is used **only** for binary file storage (new project, private buckets). The service-role key never
  leaves the server; the browser only ever receives short-lived signed URLs, issued after an authorisation check.
* **Same-origin API**: Vercel rewrites `/api/*` to Render, so the refresh-token cookie is first-party
  (`SameSite=Lax`, `HttpOnly`, `Secure`) and no third-party cookies are required.

## Monorepo layout

```
digital-heroes/
  client/            React SPA (Vite, TS, Tailwind, shadcn-style UI, Konva designer)
    src/components/  ui/ (kit), common/, site/, product/, pricing/, designer/, upload/, csv/, dashboard/, admin/, proofs/, orders/
    src/pages/       public/, auth/, designer/, dashboard/, admin/
    src/layouts/     PublicLayout, DashboardLayout, AdminLayout
    src/services/    api.ts (axios + refresh interceptor)
    src/store/       auth (memory-only token), cart (persisted config refs)
    src/types/       api.ts – API contract types
  server/            Express API (TS)
    src/config/      env (Zod-validated), db
    src/models/      26 Mongoose models
    src/routes/      versioned REST routers under /api/v1
    src/controllers/ thin HTTP adapters
    src/services/    business logic (pricing, render, production, csv, proof, pipeline, payment, …)
    src/middleware/  auth/RBAC, validation, rate limits, uploads, errors
    src/jobs/        in-process job runner + CSV worker
    src/scripts/     seed, Supabase bucket setup
    tests/           Vitest + Supertest (in-memory MongoDB replica set)
  docs/              this documentation
  render.yaml        Render blueprint · client/vercel.json  Vercel config
```

## Key design decisions

| Concern | Decision |
|---|---|
| Product model | One parameter-driven `Product` per product type; size/qty ranges, material & finish refs, `ProductAttribute` options. No SKU explosion; new divisions are data. |
| Pricing | Pure server function `quote()`; integer minor units; rules (`PricingRule`) hold discount tiers & tax, scoped global → category → product. Client displays quotes but the order endpoint re-prices everything. |
| Design model | Element list in millimetres (shared by Konva designer and server renderer). Text uses explicit lines + shrink-to-fit rules, so the server can reproduce layout deterministically. |
| Rendering | Server converts text to **vector glyph paths** with opentype.js using the *same* WOFF font files the browser loads, producing SVG → PNG (sharp) and vector PDF (pdf-lib, TrimBox/BleedBox). Proofs and print files come from one engine. |
| Immutability | Orders snapshot product, price and artwork. `ProofVersion` has schema hooks that reject edits to content fields and decided statuses; production files reference the exact approved version. |
| Approval gate | `generateProductionFiles` and every download re-check `approvedProofVersion.status === 'approved'` → 423 LOCKED otherwise. |
| Pipeline | Explicit state machine (`pipeline.service.ts`) with role-based transition rules; QUOTE→ORDER only from the verified Stripe webhook. |
| Payments | Stripe Checkout, webhook signature verification, `WebhookEvent` unique index for idempotency, amount/currency re-check. |
| Auth | 15-min JWT access token kept in memory; rotating opaque refresh token (hashed in DB) in httpOnly cookie with reuse detection; bcrypt cost 12; password reset tokens hashed & single-use. |
| Isolation | `scopeToOwner` / `assertOwnerOrAdmin` helpers return 404 for foreign records (no existence leaks). |
| Heavy work | CSV merges and production generation run on the server in a background job runner; state is persisted on the documents so restarts can recover. |
| Observability | pino structured logs (secrets redacted), `AuditLog` for security/production events, `/api/v1/health`. |

## Scalability path (PRD §14)
* New divisions / template groups: add `ProductCategory`, `Product`, `ProductTemplate` documents — no code change.
* Corporate / multi-account ordering: `User.organization` is reserved; ownership scoping is centralised in `utils/ownership.ts`.
* Mobile app: the REST API is client-agnostic (JWT bearer auth; refresh endpoint works with any client that stores the token securely).
* Xero: invoices already carry Xero's import shape; `externalRefs.xeroInvoiceId` reserved; CSV export available today.
* Horizontal scale: replace the in-process job runner with BullMQ/Redis (same `registerJob/enqueue` interface); stateless API.
