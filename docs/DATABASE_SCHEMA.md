# Database schema (MongoDB Atlas, Mongoose 8)

Source of truth: `server/src/models/*.ts`. All collections have `createdAt`/`updatedAt` timestamps unless noted.
Money fields are **integer minor units (paise)**; dimensions are **millimetres**; font sizes are **points**.

## Entity relationships

```
User 1─* Design *─1 Product *─1 ProductCategory
User 1─* ArtworkFile                Product 1─* ProductAttribute
User 1─* Order 1─* OrderItem        Product *─* Material (materials, finishes)
OrderItem *─1 Product               Product 1─* ProductTemplate
OrderItem 0..1─1 Design (+ immutable designSnapshot)      PricingRule ─ (global | category | product)
OrderItem *─* ArtworkFile           OrderItem 0..1─1 CSVJob 1─* CSVJobRow
OrderItem 1─1 Proof 1─* ProofVersion 1─0..1 ProofApproval
                                ProofVersion 1─* ProofChangeRequest
OrderItem 1─* ProductionFile *─1 ProofVersion (the approved one)
Order 1─* Payment     Order 1─1 Invoice     User 1─* Notification     AuditLog *─1 User (actor)
User 1─* RefreshToken          Counter (sequences)     Setting (key/value)     WebhookEvent (idempotency)
```

## Collections

| Model | Purpose | Key fields | Indexes / constraints |
|---|---|---|---|
| **User** | Customer or admin account | email, passwordHash (select:false, bcrypt), name, phone, company, role `customer\|admin`, isActive, address{}, notificationPrefs.email, lastLoginAt, passwordChangedAt, passwordResetTokenHash/Expires (select:false), organization (reserved) | email unique; role; text(name,email,company) |
| **RefreshToken** | Rotating refresh sessions | user→User, tokenHash (sha256), family, expiresAt, revokedAt, replacedByHash, ip, userAgent | tokenHash unique; family; TTL on expiresAt |
| **ProductCategory** | Division | slug, name, tagline, description, image, accent, sortOrder, isActive, printDefaults{bleedMm,safeMm,dpi} | slug unique |
| **Product** | Parameter-driven product | slug, name, category→ProductCategory, summary, description, highlights[], images[], tags[], pricing{baseUnitPrice, ratePerSqCm, setupFee, minUnitPrice}, dimensions{min/max width/height, stepMm, defaults, presets[]}, quantity{min,max,step,default}, materials[]→Material, finishes[]→Material, print{bleedMm, safeMm, dpi, shape, cornerRadiusMm, allowedFonts[], min/maxFontSizePt}, supportsDesigner/Upload/VariableData, leadTimeDays, isActive, sortOrder | slug unique; category; isActive; text(name,summary,tags) |
| **ProductAttribute** | Product-specific option | product→Product, key, label, type `select\|boolean\|number\|text`, required, defaultValue, options[{value,label,pricePerUnit,pricePerOrder,priceMultiplier}], booleanPrice, numberConfig{min,max,pricePerUnitPerStep}, textConfig, sortOrder | (product,key) unique |
| **Material** | Substrate or finish | slug, name, kind `substrate\|finish`, description, swatch, thicknessMm, priceMultiplier, pricePerSqCm, pricePerUnit, isActive | slug unique; kind |
| **PricingRule** | Configurable pricing | name, type `volume_discount\|tax`, scope `global\|category\|product`, category, product, tiers[{minQty,maxQty,percent}], taxRate, taxLabel, priority, isActive | (type,scope,isActive) |
| **ProductTemplate** | Starting layout | name, product→Product, widthMm, heightMm, background, elements[DesignElement], placeholders[], thumbnail, tags, isActive | product |
| **DesignElement** | Embedded element schema | id, type `text\|image\|shape`, x,y,width,height (mm), rotation, opacity, locked, zIndex; text: text, fontFamily, fontWeight, fontSize, fill, align, verticalAlign, letterSpacing, lineHeight, fit `none\|shrink`, min/maxFontSize, textTransform; image: artworkFile→ArtworkFile, imageFit; shape: shape, stroke, strokeWidth, cornerRadius | embedded (no _id) in Design, ProductTemplate and snapshots |
| **Design** | Saved customer design | owner→User, product→Product, template, name, widthMm, heightMm, bleedMm, safeMm, background, elements[], placeholders[], configuration, thumbnail{bucket,key}, version, isArchived | owner; (owner,updatedAt) |
| **ArtworkFile** | Upload metadata (binary in Supabase) | owner→User, originalName, mimeType, kind `png\|jpg\|svg\|pdf\|ai\|csv`, purpose, sizeBytes, checksum (sha256), storage{bucket,key}, preview{supported,bucket,key,widthPx,heightPx,note}, meta{widthPx,heightPx,dpi,pageCount,pageWidthMm,pageHeightMm,hasAlpha}, warnings[], deletedAt | owner |
| **Order** | Customer order / job | orderNumber `DH-YYYY-NNNNNN`, customer→User, status (pipeline), statusHistory[{from,to,by,byRole,note,at}], paymentStatus, currency, totals{subtotal,discount,net,tax,total,taxRate,taxLabel}, itemCount, categorySlugs[], customerDetails{}, notes, reorderOf→Order, stripeCheckoutSessionId, productionReady, paidAt, completedAt, archivedAt, cancelledAt | orderNumber unique; (customer,createdAt); (status,createdAt); categorySlugs; productionReady; archivedAt; text(orderNumber, customer name/email) |
| **OrderItem** | Configured line | order→Order, customer→User, lineNumber, product→Product, productSnapshot{}, configuration{widthMm,heightMm,quantity,material,finish,options,labels}, pricing (full quote snapshot), lineTotal, artworkSource, design→Design, designSnapshot (immutable copy), artworkFiles[]→ArtworkFile, csvJob→CSVJob, proof→Proof, proofState, approvedProofVersion→ProofVersion, productionFilesGeneratedAt, reorderOfItem | (order,lineNumber) unique; proofState |
| **Payment** | Stripe payment attempt | order, customer, provider, stripeCheckoutSessionId, stripePaymentIntentId, amount, currency, status, paidAt, failureReason, eventIds[] | stripeCheckoutSessionId unique |
| **WebhookEvent** | Webhook idempotency | eventId, type, status, error, processedAt | eventId unique |
| **Invoice** | Accounting-ready invoice | invoiceNumber `INV-YYYY-NNNNNN`, order (unique), customer, issuedAt, status, currency, lines[{description,quantity,unitAmount,discountAmount,lineAmount,taxAmount,accountCode,taxType,itemCode}], subtotal, discount, tax, total, taxRate, taxLabel, billingDetails, pdf{bucket,key}, externalRefs.xeroInvoiceId | invoiceNumber unique; order unique |
| **Proof** | Proof container per item | order, orderItem (unique), customer, status, currentVersion, latestVersion, approvedVersion | orderItem unique |
| **ProofVersion** | **Immutable** revision | proof, order, orderItem, version, source, designSnapshot, artworkFiles[], csvJob, files{previewPng,proofPdf}, checksum, createdBy, notes, status `pending\|approved\|changes_requested\|superseded`, decidedAt, supersededBy (write-once), supersedeReason | (proof,version) unique; hooks block edits/deletes |
| **ProofApproval** | Approval log | proofVersion (unique), proof, order, version, approvedBy, approvedByName/Email, approvedAt, method `customer\|reorder_carryover`, carriedFrom→ProofApproval, checksum, statement, ip, userAgent | proofVersion unique |
| **ProofChangeRequest** | Change request / comment | proofVersion, proof, order, version, kind, author, authorRole, authorName, message, status, resolvedByVersion | proofVersion; proof |
| **CSVJob** | Variable-data merge job | owner, design, template, product, order, orderItem, sourceFile→ArtworkFile, status, columns[], placeholders[], mapping{}, uniqueColumn, requiredPlaceholders[], stats{}, progress, outputs{zip,combinedPdf,report}, error, queued/started/finishedAt | owner; order; status |
| **CSVJobRow** | One CSV row | job, rowIndex, data{}, status, issues[{field,code,message}], warnings[], fit{}, output{fileName,key} | (job,rowIndex) unique; status |
| **ProductionFile** | Print-ready output | order, orderItem, proofVersion (approved), kind `print_pdf\|print_png\|vdp_zip\|vdp_pdf\|job_ticket`, fileName (`OrderID_ProductType_Date_Output`), storage{bucket,key}, contentType, sizeBytes, checksum, dpi, bleedMm, widthMm, heightMm, pageCount, generatedBy, generatedAt, downloadCount, lastDownloadedAt/By | order; orderItem |
| **Notification** | In-app + email notification | user, type, title, message, link, meta, readAt, email{status,sentAt,error} | (user,createdAt) |
| **AuditLog** | Append-only audit trail | actor, actorRole, action, entityType, entityId, summary, meta, ip, userAgent (createdAt only) | action; entityId; createdAt; updates blocked |
| **Counter** | Atomic sequences | _id (name), seq | — |
| **Setting** | Store settings | key, value, updatedBy | key unique |

## Integrity rules enforced in code
* Prices on `Order`/`OrderItem` are always written from `pricing.service.quote()` — request bodies never carry totals.
* `ProofVersion` content is immutable (pre-save/pre-update hooks); a decided status cannot change; deletes are blocked.
* `ProductionFile` rows always reference the approved `ProofVersion` they were rendered from.
* Customer reads are scoped by owner/customer field; foreign ids return 404.
* Seed: `npm run seed` (or automatically when `USE_MEMORY_DB=true`) creates 6 divisions, 12 products, materials, attributes, templates, pricing rules, settings, demo users and demo order history.
