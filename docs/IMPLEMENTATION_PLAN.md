# Implementation plan (48-hour challenge)

Critical path first: **configure → price → design/upload → order → pay (webhook) → proof → approve → print files → produce → reorder**.

## Day 1
| Block | Work | Status |
|---|---|---|
| 1 | PRD analysis, ambiguity log (`PRD_ANALYSIS.md`), architecture, API contract | done |
| 2 | Monorepo, Express core (env, errors, RBAC, validation, rate limits, storage abstraction, job runner), 26 Mongoose models | done |
| 3 | Auth (register/login/refresh rotation/logout/reset/change password) + tests | done |
| 4 | React foundation: design tokens, UI kit, router, API client with silent refresh, stores | done |
| 5 | Parallel modules (contract-driven): catalogue + pricing + seed · render engine + designs + uploads + production + CSV · orders + payments + proofs + pipeline + admin/reports · public site · designer · dashboards | in progress |

## Day 2
| Block | Work |
|---|---|
| 6 | Integration: wire modules, fix contract drift, run full server test suite |
| 7 | Playwright end-to-end: register → configure → design → order → (signed webhook) → proof approve → admin production download → reorder; mobile viewport |
| 8 | Security pass: headers, CORS, rate limits, upload sanitising, isolation tests, dependency audit |
| 9 | Deployment: MongoDB Atlas, Supabase project + private buckets, Stripe test keys + webhook, Render API, Vercel SPA |
| 10 | Live verification on production URLs, screenshots, testing report, requirement completion table |

## Parallelisation
Six module owners worked concurrently against `docs/BUILD_CONTRACT.md` (ownership map + function signatures + response types),
with stubs committed first so every module compiled independently. Integration and end-to-end testing were done centrally.
