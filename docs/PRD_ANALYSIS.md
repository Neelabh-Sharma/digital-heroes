# PRD analysis — Digital Heroes PRD (Level 2), v1.0 March 2026

Source: `Digital_Heroes_PRD_level 2.pdf` (11 pages, 16 sections). This document extracts every requirement, records the
decisions taken where the PRD is silent or ambiguous (PRD p.11: *"Where it is silent, make a reasonable decision,
document it, and be ready to defend it"*), and maps each requirement to its implementation and test.
The live completion status is tracked in `TESTING_REPORT.md` → *Requirement completion table*.

## 1. Requirements extracted

| # | PRD § | Requirement | Implementation | Test |
|---|---|---|---|---|
| R1 | §1, §4 | Six divisions: labels & stickers, race & event numbers, MTB boards, stamps, trophies, laser-cut | `ProductCategory` documents (data, not code) + 12 seeded products (`server/src/scripts/seedData.ts`); division hub & pages (`client/src/pages/public`) | `catalog.test.ts` |
| R2 | §4 | Parameter-driven products, no SKU per size; dynamic size, material, orientation, quantity | One `Product` doc with dimension/qty ranges + `Material` (substrate/finish) refs + `ProductAttribute` options; configurator on product page | `pricing.test.ts`, `catalog.test.ts` |
| R3 | §2, §5 | Instant per-unit pricing by product, size, quantity; updates live | `services/pricing.service.ts` (`POST /pricing/quote`), debounced client hook | `pricing.test.ts` |
| R4 | §5 | Automatic volume discounts from a quantity floor | `PricingRule` type `volume_discount` (global/category/product scopes), default tiers 0/5/10/15/20% | `pricing.test.ts` (tier boundaries) |
| R5 | §5 | VAT-inclusive totals at a glance, confirmed at checkout | `PricingRule` type `tax` (GST 18% default); quotes return net, tax, total; order totals recomputed server-side | `pricing.test.ts`, `orders.test.ts` |
| R6 | §5 | Stripe (PCI) checkout; per-order, **no subscriptions** | Stripe Checkout `mode: payment`; webhook confirmation | `payments.test.ts` |
| R7 | §5 | Order capture against the customer account | `Order` + `OrderItem` with price/config/artwork snapshots | `orders.test.ts` |
| R8 | §5, §14 | Accounting-ready (Xero data shape); Xero API path | `Invoice` lines shaped like Xero import; `GET /reports/xero-export.csv`; `externalRefs.xeroInvoiceId` placeholder | `admin/reports tests` |
| R9 | §6 | Template-driven editing: text, fonts, sizes, colours, logos, move/resize/rotate | Konva designer (`client/src/pages/designer`), `ProductTemplate` | Playwright designer spec |
| R10 | §6 | Print-area constraints — unprintable artwork cannot be created | Client drag/transform bounds + **server validation on save** (`DESIGN_OUT_OF_BOUNDS`) | `designs.test.ts` |
| R11 | §6 | Real-time proof preview — what is approved matches what is printed | Server render engine produces the proof PNG from the same snapshot used for print files | `render.test.ts`, `proofs.test.ts` |
| R12 | §6 | Upload path: PDF, SVG, AI, PNG | `POST /uploads` with magic-byte validation, SVG sanitising, honest previews | `uploads.test.ts` |
| R13 | §6, §9 | Saved designs stored against the account | `Design` collection, `/dashboard/designs` | `designs.test.ts` |
| R14 | §7 | Automated per-order hi-res PDF and PNG with bleed & resolution per product type | `services/production.service.ts` + `services/render/*` (vector PDF with TrimBox/BleedBox, PNG at product DPI) | `production.test.ts`, `render.test.ts` |
| R15 | §7 | Naming `OrderID_ProductType_Date_Output`, order-based directories | `utils/naming.ts`, storage keys `orders/<ORDER>/…` | `production.test.ts` |
| R16 | §7 | Server-side CSV merge: one artwork per row (race numbers, bulk) | `services/csv.service.ts` + `jobs/csvWorker.ts`, ZIP via archiver | `csv.test.ts` |
| R17 | §4, §7 | Per-placeholder fitting: shrink-to-fit, tracking, min/max font size | `fit`, `letterSpacing`, `minFontSize`, `maxFontSize` on `DesignElement`; same algorithm validates CSV rows | `render.test.ts`, `csv.test.ts` |
| R18 | §8 | Versioned proofs v1, v2… against the order | `Proof` + immutable `ProofVersion` | `proofs.test.ts` |
| R19 | §8 | Approval logs: who approved which version and when | `ProofApproval` (user, name, email, IP, UA, timestamp, checksum) | `proofs.test.ts` |
| R20 | §8 | Change requests before final approval | `ProofChangeRequest`; order returns to ARTWORK | `proofs.test.ts` |
| R21 | §8 | Approval gate: print-ready files unlock only once a proof is approved | `generateProductionFiles` → 423 LOCKED; download re-checks | `production.test.ts`, `pipeline.test.ts` |
| R22 | §9 | Secure login & registration | JWT access + rotating httpOnly refresh tokens, bcrypt | `auth.test.ts` |
| R23 | §9, §10 | Order history with status and files | `/dashboard/orders` | Playwright |
| R24 | §9, §10 | One-click reorder from saved artwork without redesigning | `POST /orders/:id/reorder` | `reorder.test.ts` |
| R25 | §10 | Customer dashboard modules: account/profile, order history + status, saved designs configuration, active proofs + version state, reorder, downloadable invoices | `client/src/pages/dashboard/*` | Playwright |
| R26 | §10 | Customer never sees production files or other customers' data | ownership scoping (`utils/ownership.ts`), production routes admin-only | `isolation.test.ts` |
| R27 | §11 | Pipeline QUOTE → ORDER → ARTWORK → PROOF → PRODUCTION → COMPLETED | `services/pipeline.service.ts` state machine | `pipeline.test.ts` |
| R28 | §11 | Searchable job DB (status, customer, date, product type) | `GET /orders` admin filters | `admin.test.ts` |
| R29 | §11 | Ready-for-production indicators | `order.productionReady`, `/production/orders/:id` | `pipeline.test.ts` |
| R30 | §11 | Download production files (hi-res PDFs, per-row CSV artwork) | `/production/files/:id/download`, `/csv/jobs/:id/download` (admin) | `production.test.ts`, `csv.test.ts` |
| R31 | §11 | Advance the pipeline with status updates | `PATCH /admin/orders/:id/status` | `pipeline.test.ts` |
| R32 | §11 | Reports: orders, revenue, product-family throughput | `GET /reports/summary` | `admin.test.ts` |
| R33 | §11 | Archive completed work for fast retrieval | `archivedAt` + archived filter | `admin.test.ts` |
| R34 | §3 | Three roles with clearly defined permissions | Visitor (public routes), Customer, Admin via `authorize()` middleware | `isolation.test.ts`, `catalog.test.ts` |
| R35 | §12 | Boutique-industrial UI; product hub of equal tiles; live calculator; gallery by family; mobile-first; subtle motion | Tailwind tokens, Space Grotesk/Inter, Framer Motion, `/gallery` | Playwright mobile viewport |
| R36 | §13 | Mobile-first, fast, secure auth with HTTPS | Vite code-splitting, HSTS (Vercel), helmet | manual + Playwright |
| R37 | §13 | Email notifications: order updates, proof status, completion | `services/notification.service.ts` + nodemailer (SMTP) | `payments.test.ts` (outbox) |
| R38 | §13 | Server-side file generation & CSV merge | Express services + job runner | `production.test.ts`, `csv.test.ts` |
| R39 | §14 | New divisions/template groups without rework; corporate accounts; mobile app; Xero | data-driven categories, `User.organization` placeholder, REST API, Xero-shaped invoices | design review |
| R40 | §15 | Live URL, customer & admin credentials, documented DB, clean source | Deployment (Vercel + Render + Atlas + Supabase), docs | `DEPLOYMENT_GUIDE.md` |
| R41 | §15 | **New** Vercel account and **new** Supabase project; env vars never committed | `.env.example` only; `.gitignore` blocks `.env*` | repo check |

## 2. Ambiguities and decisions

| Topic | PRD says | Decision | Rationale |
|---|---|---|---|
| Stack | Recommends Next.js + Supabase | **MERN** (React/Vite, Express, MongoDB Atlas) with **Supabase Storage** for files | Mandated by the challenge brief; PRD allows "equivalents if justified". Supabase is still used (new project) for private file storage. |
| Currency & tax | "VAT-inclusive", Xero | INR + GST 18 %, label configurable ("GST"/"VAT") | digitalheroes.co.in is an Indian business; rate/label are data in `PricingRule`. |
| Volume discount base | "from a defined floor" | Discount applies to the per-unit portion, not one-off setup/per-order fees | Setup costs don't scale with quantity; avoids discounts exceeding cost. |
| Tier boundaries | e.g. "from 100 units" | 1–49 0 %, 50–99 5 %, 100–249 10 %, 250–499 15 %, 500+ 20 % (configurable, product/category overrides) | Matches challenge brief sample rules. |
| Print area | "editing locked to defined print areas" | Text must stay inside the **safe** box, images/shapes may extend into the **bleed** box; enforced client- and server-side | Standard prepress practice: backgrounds bleed, type stays safe. |
| Proof preview | "what is approved matches what is printed" | Proof PNG/PDF and production PDF/PNG are rendered by the **same server engine** from the **same immutable snapshot**; checksum shown and required on approval | Eliminates client/server rendering drift as a source of disputes. |
| Unsupported previews | Upload PDF/AI | PDF/AI originals are preserved and embedded as vector pages in print PDFs; no raster preview is faked — UI shows page count/size and an explanatory note | Honest preview requirement; Sharp's prebuilt libvips has no PDF rasteriser. |
| When proofs are issued | silent | On payment the system auto-issues proof v1 per item (setting `autoIssueProofs`, default on); admins can issue further versions | Keeps the pipeline moving without manual steps; admin stays in control. |
| Re-approving after approval | "never a question which file was approved" | An approved version is immutable and can never be replaced silently; an admin may issue a superseding version only with an explicit reason (audited), which re-locks production | Satisfies both traceability and real-world corrections. |
| Reorder approvals | "re-place a previous order … without redesigning" | Reorder clones configuration + approved snapshot and re-prices at today's rules; the new proof is auto-approved as `reorder_carryover`, linked to the original approval record | Repeat jobs become one click while the approval chain stays auditable. |
| Customer exports | Customer never sees production files | Customers may export their own design as a watermarked "PROOF" PDF/SVG/PNG; production files are admin-only | Lets customers share drafts without leaking print-ready output. |
| CSV processing | server-side | Customers upload, map, validate and preview (3 watermarked rows); ZIP generation of production artwork is admin-only and gated by proof approval | Same gate as other production files. |
| Email | non-negotiable | Real SMTP via nodemailer when configured; otherwise messages are logged and in-app notifications still work. Status of every email is stored on the notification | No silent drops; honest status until SMTP credentials exist. |
| Corporate accounts | "extensible toward" | `User.organization` reference reserved; ownership helpers centralised so org scoping is one change | Scalability without speculative features. |
| Payment confirmation | — | Only the Stripe webhook (signature-verified, idempotent, amount-checked) marks orders paid; the success redirect only polls status | Prevents forged "success" URLs. |
