# Build contract (internal, for parallel module owners)

Repo root: `C:\Users\lenovo\Desktop\Digital Heroes Test\digital-heroes` (npm workspaces: `server`, `client`).
Windows + Git Bash. **Use the Write/Edit tools for files** (bash heredocs with quotes break here).

## Rules for every module owner
1. Only create/edit files you own (see ownership map). Shared files (`server/src/app.ts`, `server/src/routes/index.ts`,
   `server/src/middleware/*`, `server/src/utils/*`, `server/src/config/*`, `client/src/types/api.ts`, `client/src/components/ui/*`,
   `client/src/App.tsx`, `client/src/services/api.ts`, `client/src/store/*`) are read-only for you. If you truly need a change there,
   make the smallest **additive** edit and list it in your final report.
2. Model files: you may make **additive** field changes only to the models you own (ownership map).
3. **Do not run `npm install`.** Everything needed is installed (see package lists). If something is missing, work around it and report it.
4. **Do not commit** - the lead commits.
5. No fake functionality. If something depends on credentials (Stripe/Supabase/SMTP) implement the real integration and make it fail honestly with a clear error when unconfigured.
6. Code quality: TypeScript strict, small focused modules, comments where intent is non-obvious, consistent API envelope.
7. Server tests: `cd server && npx vitest run tests/<file>.test.ts` (each test file gets its own in-memory MongoDB via `tests/setup.ts`; helpers in `tests/helpers.ts`: `app`, `createUser(role)` -> `{ user, token, auth }`). Typecheck: `cd server && npx tsc --noEmit` (ignore errors in files owned by others that are mid-edit).
8. Client: `cd client && npx tsc --noEmit` and `npx vite build`. Path alias `@/` = `client/src/`.
9. Final report: files created, endpoints/components, any contract deviations, test results (honest), known gaps.

## Server conventions
- Express 5 (async handlers may throw; errors reach `middleware/errorHandler.ts`). Throw `ApiError` (`utils/ApiError.ts`).
- Validation: `validate({ body, query, params })` from `middleware/validate.ts`; parsed values are in `req.valid.body/query/params` (req.query is read-only in Express 5).
- Responses: `ok(res, data, meta?)`, `created(res, data)`, `paginated(res, data, pageMeta(page, limit, total))`, `pageParams(req.query)` from `utils/response.ts`.
- Auth: `authenticate`, `optionalAuth`, `authorize('admin')`, `requireAdmin` (array) from `middleware/auth.ts`; `req.user = { id, role, email, name }`.
- Customer isolation: `scopeToOwner(user, filter, field)` / `assertOwnerOrAdmin(user, ownerId, 'Order')` (404 not 403) from `utils/ownership.ts`.
- Storage: `storage().put(bucket,key,buf,contentType)`, `.get`, `signedUrl({bucket,key}, downloadName?)`, `BUCKETS` from `services/storage.service.ts`. Never return bucket/key to customers for production files.
- Audit: `audit({ actor: req.user, action, entityType, entityId, summary, meta, req })`. Notifications: `notify({ userId, type, title, message, link })`, `notifyAdmins(...)`.
- Background jobs: `registerJob(name, handler, { recover })`, `enqueue(name, payload)`, `drainJobs()` (tests) from `jobs/index.ts`.
- Money = integer minor units (paise), currency `env.CURRENCY` (default `inr`). Sizes in mm. Font sizes in pt.
- File naming: `productionFileName({ orderNumber, productType, output, ext })` -> `OrderID_ProductType_Date_Output.ext`; directory `orderDirectory(orderNumber)` -> `orders/<ORDERNO>` (`utils/naming.ts`).
- Upload limits/middleware: `artworkUpload.single('file')`, `csvUpload.single('file')` (`middleware/upload.ts`, memory storage).

## Ownership map
| Owner | Server files | Client files |
|---|---|---|
| **S1 catalogue/pricing** | `routes/products.routes.ts`, `routes/pricing.routes.ts`, `routes/templates.routes.ts`, `routes/gallery.routes.ts`, `controllers/{products,pricing,templates,gallery}.controller.ts`, `services/pricing.service.ts`, `services/catalog.service.ts`, `validators/{catalog,pricing}.validators.ts`, `scripts/seedData.ts`, `scripts/seed.ts`, `scripts/setupSupabase.ts`, tests `tests/{pricing,catalog}.test.ts`; models Product, ProductCategory, ProductAttribute, Material, PricingRule, ProductTemplate, Setting | - |
| **S2 render/designs/uploads/production/CSV** | `services/render/**` (keep `index.ts` signatures), `services/design.service.ts`, `services/upload.service.ts`, `services/production.service.ts`, `services/csv.service.ts`, `jobs/csvWorker.ts`, `routes/{designs,uploads,production,csv}.routes.ts`, their controllers & validators, `server/assets/**`, tests `tests/{render,designs,uploads,production,csv}.test.ts`; models Design, DesignElement, ArtworkFile, CSVJob, CSVJobRow, ProductionFile | - |
| **S3 orders/payments/proofs/admin** | `services/{order,pipeline,payment,proof,invoice,report,admin}.service.ts`, `routes/{orders,payments,proofs,invoices,admin,reports,notifications}.routes.ts`, `controllers/payments.controller.ts` (keep `stripeWebhook` export) + other controllers, validators, `scripts/seedDemoOrders.ts`, tests `tests/{orders,payments,proofs,pipeline,admin,reports,isolation,reorder}.test.ts`; models Order, OrderItem, Payment(+WebhookEvent), Invoice, Proof, ProofVersion, ProofApproval, ProofChangeRequest, Notification | - |
| **C1 public site** | - | `layouts/PublicLayout.tsx`, `pages/public/**`, `pages/auth/**`, `components/site/**`, `components/product/**`, `components/pricing/**`, `hooks/useQuote.ts`, `hooks/useCatalog.ts`, `client/public/images/**` |
| **C2 designer/uploads/CSV UI** | - | `pages/designer/**`, `components/designer/**`, `components/upload/**` (keep `ArtworkUploader` props), `components/csv/**`, `hooks/useDesigner*.ts`, `utils/design*.ts` |
| **C3 dashboards** | - | `layouts/DashboardLayout.tsx`, `layouts/AdminLayout.tsx`, `pages/dashboard/**`, `pages/admin/**`, `components/dashboard/**`, `components/admin/**`, `components/proofs/**`, `components/orders/**` |

## Catalogue (seed, fixed slugs - images are created by C1 at these paths)
Divisions (`ProductCategory.slug`, image `/images/divisions/<slug>.svg`):
`labels-stickers` Labels & Stickers · `race-numbers` Race & Event Numbers · `mtb-boards` MTB Boards · `stamps` Stamps · `trophies` Trophies · `laser-cut` Laser-Cut Work

Products (`Product.slug`, image `/images/products/<slug>.svg`):
- labels-stickers: `custom-vinyl-stickers`, `roll-product-labels`
- race-numbers: `running-race-bibs` (supportsVariableData), `event-lanyard-passes` (supportsVariableData)
- mtb-boards: `mtb-handlebar-number-boards` (supportsVariableData), `mtb-pit-boards`
- stamps: `self-inking-stamps`, `wooden-rubber-stamps`
- trophies: `acrylic-trophies`, `engraved-award-plaques`
- laser-cut: `laser-cut-signs`, `laser-cut-acrylic-shapes`

Gallery items (Setting key `gallery`; image `/images/gallery/<id>.svg`): ids `gallery-<divisionSlug>-1` and `gallery-<divisionSlug>-2` for each of the six divisions (12 items).

Templates: at least one per product. Variable-data templates use placeholders: race bibs `{{bib}}`, `{{name}}`; lanyard passes `{{name}}`, `{{role}}`; MTB boards `{{number}}`, `{{rider}}`.

Demo accounts (seed): admin `admin@digitalheroes.demo` / `Admin@12345`; customer `customer@digitalheroes.demo` / `Customer@12345`.

Default pricing rules (configurable via PricingRule): global volume discount tiers 1-49: 0%, 50-99: 5%, 100-249: 10%, 250-499: 15%, 500+: 20%; global tax GST 18% (`taxRate: 0.18`).

## Designer fonts (client CSS families == server font files in `node_modules/@fontsource/<pkg>/files/<pkg>-latin-<weight>-normal.woff`)
`Inter` (400,700) · `Space Grotesk` (400,700) · `Oswald` (400,700) · `Roboto Slab` (400,700) · `Bebas Neue` (400 only) · `Playfair Display` (400,700) · `JetBrains Mono` (400,700).
Server parses WOFF with opentype.js (verified working) and converts text to vector paths.

## Design coordinate model (see `server/src/models/DesignElement.ts`)
mm units; origin = trim top-left; bleed box = [-bleed, w+bleed]; safe box = [safe, w-safe]; x/y/width/height = unrotated box; rotation (deg) about box centre; fontSize/letterSpacing in pt (1pt = 25.4/72 mm); explicit `\n` line breaks only (no auto word-wrap); `fit: 'shrink'` reduces size from min(fontSize,maxFontSize) down to minFontSize until every line fits the box width and all lines fit the box height; below minFontSize -> overflow (error for CSV rows, warning in designer).
**Print-area rules** (enforced on server save AND in the designer): text elements' rotated bounding boxes must lie inside the safe box; image/shape elements inside the bleed box; font family must be in product `print.allowedFonts` (empty = all seven) and font sizes within product `print.minFontSizePt..maxFontSizePt`.

## API contract
Client types: `client/src/types/api.ts` (authoritative shapes). All under `/api/v1`. (A) = admin only, (C) = authenticated customer (own data only; admins may access all), (P) = public.

**S1** - `GET /products/categories` (P, with productCount) · `GET /products?category=&q=&page=&limit=` (P, populated category/materials/finishes, `fromPrice`) · `GET /products/:slug` (P) -> `ProductDetail` · (A) `GET /products/admin/all`, `POST /products`, `PATCH /products/:id`, `DELETE /products/:id` (deactivate), `GET|POST /products/materials`, `PATCH /products/materials/:id`, `POST /products/categories`, `PATCH /products/categories/:id`, `GET|POST /products/:id/attributes`, `PATCH|DELETE /products/attributes/:attrId` · `POST /pricing/quote` (P) body `QuoteRequest` -> `PriceQuote` · `GET /pricing/rules` (P: active discount tiers + tax) · (A) `POST /pricing/rules`, `PATCH /pricing/rules/:id`, `DELETE /pricing/rules/:id` · `GET /templates?product=<id>` (P), `GET /templates/:id` (P) -> `Template`, (A) `POST|PATCH|DELETE /templates[/:id]` · `GET /gallery?category=` (P) -> `GalleryItem[]`.
Exported service: `quote(input): Promise<PriceQuote>` in `services/pricing.service.ts` (validates dimensions/qty/material/finish/options against product; 422 on invalid).

**S2** - Designs (C): `GET /designs?page=`, `GET /designs/:id`, `POST /designs` (`DesignInput`), `PATCH /designs/:id`, `DELETE /designs/:id` (archive), `POST /designs/:id/duplicate`, `POST /designs/:id/preview` -> `{ url }` (signed PNG with guides), `GET /designs/:id/export?format=svg|pdf|png` -> `{ url }` (watermarked "PROOF" customer export). Save validates print-area rules -> 422 `DESIGN_OUT_OF_BOUNDS` with per-element details.
Uploads (C): `POST /uploads` multipart `file` + field `purpose` -> `ArtworkFile` (+ signed `previewUrl`); `GET /uploads`, `GET /uploads/:id`, `DELETE /uploads/:id`. Magic-byte validation (PNG, JPG, SVG [sanitised: no script/foreignObject/event handlers/external refs], PDF, AI [PDF-compatible or PostScript]); preview PNG for raster/SVG via sharp; PDF/AI: page count & size via pdf-lib and an honest `preview.note` (no fake raster); low-DPI warnings.
CSV (C, ownership enforced): `POST /csv/jobs` multipart `file` + `designId` -> `CsvJob` with `columns`, `placeholders`, `suggestedMapping`; `GET /csv/jobs/:id`; `GET /csv/jobs/:id/rows?status=&page=`; `PATCH /csv/jobs/:id/mapping` `{ mapping, uniqueColumn?, requiredPlaceholders? }` -> validates all rows (missing values, duplicates on uniqueColumn, text overflow with the template's fit rules & font limits, max length) -> job with stats; `POST /csv/jobs/:id/preview` `{ rows?: number[] }` -> `{ previews: { rowIndex, url }[] }` (watermarked, max 3); (A) `POST /csv/jobs/:id/process` (requires linked order item with approved proof) -> queued; (A) `GET /csv/jobs/:id/download` -> `{ url }` ZIP (one PDF per row + combined PDF + report.csv).
Production (A): `GET /production/orders/:orderId` -> `ProductionStatus`; `POST /production/orders/:orderId/generate` (all approved items); `POST /production/items/:itemId/generate`; `GET /production/files/:fileId/download` -> `{ url, fileName }` (re-checks approved proof; increments downloadCount; audit). `GET /production/queue` -> items/orders in PROOF/PRODUCTION with readiness flags.
Exported services: `snapshotFromDesign`, `snapshotFromUploads` (design.service), `generateProductionFiles` (production.service), `sampleVariables`, `attachCsvJobToOrderItem`, `cloneCsvJob` (csv.service), render API in `services/render/index.ts`.

**S3** - Orders: `POST /orders` (C) `CreateOrderInput` -> `Order` (status QUOTE, items priced by `quote()`, snapshots via design.service, CSV via `attachCsvJobToOrderItem`; each item needs exactly one artwork source) · `GET /orders?status=&page=` (C own / A all with `q, status, customer, category, from, to, archived`) · `GET /orders/:id` (C/A) with `items` (+ signed `previewUrl`), `invoice`, `allowedTransitions` (A) · `POST /orders/:id/cancel` (C while QUOTE) · `POST /orders/:id/reorder` (C) -> new QUOTE order cloned from previous configuration + approved artwork (fresh server pricing; approvals carried forward as `reorder_carryover` referencing the original approval) · `PATCH /orders/:orderId/items/:itemId/artwork` (C) `{ designId } | { artworkFileIds }` -> new snapshot + new proof version (only before approval).
Payments: `POST /payments/checkout-session` (C) `{ orderId }` -> `{ url, sessionId }` (Stripe Checkout, server amounts, metadata orderId) · `POST /payments/webhook` (Stripe, raw body, signature verified, idempotent via WebhookEvent; `checkout.session.completed` with `payment_status=paid` & amount match -> order ORDER + paid, Invoice + PDF, notifications; `checkout.session.expired`/`payment_intent.payment_failed` handled) · `GET /payments/orders/:orderId/status` (C) -> `{ paymentStatus, status }`.
Proofs: `GET /proofs?status=` (C own / A all) · `GET /proofs/:id` -> `Proof` with `versions` (signed preview/pdf URLs), `approvals`, `comments` · (A) `POST /proofs/items/:itemId/versions` `{ notes?, supersedeApproved?: boolean, reason?: string }` (new version from current item artwork; refuses if an approved version exists unless supersedeApproved+reason) · (C) `POST /proofs/versions/:versionId/approve` `{ checksum }` (must match) · (C) `POST /proofs/versions/:versionId/request-changes` `{ message }` · (C/A) `POST /proofs/versions/:versionId/comments` `{ message }`.
Invoices: `GET /invoices` (C/A), `GET /invoices/:id` , `GET /invoices/:id/download` -> `{ url }`.
Notifications (C): `GET /notifications?unread=`, `GET /notifications/unread-count` -> `{ count }`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`.
Admin (A): `GET /admin/overview` -> `AdminOverview` · `PATCH /admin/orders/:id/status` `{ to, note? }` · `POST /admin/orders/:id/archive` / `unarchive` · `GET /admin/customers?q=&page=` · `GET /admin/customers/:id` · `PATCH /admin/users/:id` `{ isActive?, role? }` (cannot change self) · `GET /admin/settings`, `PATCH /admin/settings` · `GET /admin/audit-logs?page=`.
Reports (A): `GET /reports/summary?from=&to=` -> `ReportSummary` · `GET /reports/xero-export.csv?from=&to=` (Xero invoice import columns).

## Pipeline rules (S3, `services/pipeline.service.ts`)
QUOTE -> ORDER (system, payment webhook only) -> ARTWORK -> PROOF -> PRODUCTION -> COMPLETED; CANCELLED from QUOTE (customer/admin) or any non-completed (admin).
On payment: ORDER, then (Setting `autoIssueProofs`, default true) auto-move to ARTWORK and issue proof v1 for every item -> PROOF.
Change request -> item `changes_requested`, order -> ARTWORK. New version issued -> PROOF.
All items approved -> `order.productionReady = true` and production files generated (S2 `generateProductionFiles`, background). PROOF -> PRODUCTION requires productionReady. PRODUCTION -> COMPLETED (admin). Archive only COMPLETED/CANCELLED.
Every transition: statusHistory entry, audit log, customer notification (+email).

## Client conventions
- API helpers `get/getPage/post/patch/del/upload` + `errorMessage(err)` from `@/services/api`; React Query for data; `sonner` `toast` for feedback.
- UI kit: `@/components/ui/{button,input,card,select,dialog,misc}` (Button, Input, Textarea, Label, Field, Card*, Badge, Skeleton, Separator, Select*, Dialog*, Tabs*, Switch, Slider, Checkbox, Progress, Tooltip, DropdownMenu*, Table/THead/TBody/TR/TH/TD). Shared: `@/components/common/{StatusBadge (OrderStatusBadge, PaymentBadge, ProofBadge, PipelineTracker), PageHeader (PageHeader, EmptyState, ErrorState, Logo), PageLoader, ProtectedRoute}`. Utils: `cn, formatMoney(minor), formatDate, mm` from `@/lib/utils`.
- Stores: `useAuth` (`user, accessToken, ready, setSession, clear`), `useCart` (`lines, add, update, remove, clear`; `CartLine` shape in `store/cart.ts`).
- Forms: react-hook-form + zod (`@hookform/resolvers/zod`). Motion: framer-motion (subtle). Icons: lucide-react.
- Design language "boutique industrial": warm off-white `bg-background`/`paper`, charcoal-navy `ink`, forest green `forest`, copper accent `copper`/`primary` on every CTA; headings `font-display` (Space Grotesk), body Inter, technical labels `font-mono` / `.eyebrow`; utility classes `.grid-paper`, `.grid-paper-dark`, `.crop-corners`. Mobile-first; must look premium, not like a template.
- Designer deep link: `/designer/<productSlug>?w=<mm>&h=<mm>&qty=<n>&material=<id>&finish=<id>&opts=<base64url(JSON options)>&template=<id>&design=<id>`. The designer adds the configured line to the cart itself (`artworkLabel: 'Design: <name>'`, `item.designId`, `item.csvJobId` for variable data).
