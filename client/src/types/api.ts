/**
 * API CONTRACT (client view). Mirrors the Express responses under /api/v1.
 * All money values are integer minor units (paise). All sizes are millimetres.
 * Envelope: { success: true, data, meta? } | { success: false, error: { code, message, details? } }
 */

export type Role = 'customer' | 'admin';
export type ID = string;

export interface ApiEnvelope<T> {
  success: true;
  data: T;
  meta?: PageMeta & Record<string, unknown>;
}
export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}
export interface ApiErrorBody {
  success: false;
  error: { code: string; message: string; details?: { path: string; message: string }[] | unknown };
}

/* ---------------- Auth ---------------- */
export interface Address {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}
export interface User {
  id: ID;
  email: string;
  name: string;
  role: Role;
  company?: string;
  phone?: string;
  address?: Address;
  notificationPrefs?: { email: boolean };
  createdAt?: string;
}
export interface AuthResponse {
  user: User;
  accessToken: string;
}

/* ---------------- Catalogue ---------------- */
export interface Category {
  _id: ID;
  slug: string;
  name: string;
  tagline?: string;
  description?: string;
  image?: string;
  accent?: string;
  sortOrder: number;
  productCount?: number;
  printDefaults?: { bleedMm: number; safeMm: number; dpi: number };
}
export interface Material {
  _id: ID;
  slug: string;
  name: string;
  kind: 'substrate' | 'finish';
  description?: string;
  swatch?: string;
  thicknessMm?: number;
  priceMultiplier: number;
  pricePerSqCm: number;
  pricePerUnit: number;
  isActive: boolean;
}
export interface AttributeOption {
  value: string;
  label: string;
  pricePerUnit: number;
  pricePerOrder: number;
  priceMultiplier: number;
}
export interface ProductAttribute {
  _id: ID;
  product: ID;
  key: string;
  label: string;
  type: 'select' | 'boolean' | 'number' | 'text';
  helpText?: string;
  required: boolean;
  defaultValue?: unknown;
  options: AttributeOption[];
  booleanPrice?: { pricePerUnit: number; pricePerOrder: number };
  numberConfig?: { min?: number; max?: number; pricePerUnitPerStep: number };
  textConfig?: { maxLength: number };
  sortOrder: number;
}
export interface Product {
  _id: ID;
  slug: string;
  name: string;
  category: Category; // populated
  summary?: string;
  description?: string;
  highlights: string[];
  images: string[];
  tags: string[];
  pricing: { baseUnitPrice: number; ratePerSqCm: number; setupFee: number; minUnitPrice: number };
  dimensions: {
    minWidthMm: number;
    maxWidthMm: number;
    minHeightMm: number;
    maxHeightMm: number;
    stepMm: number;
    defaultWidthMm: number;
    defaultHeightMm: number;
    presets: { label: string; widthMm: number; heightMm: number }[];
  };
  quantity: { min: number; max: number; step: number; default: number };
  materials: Material[]; // populated
  finishes: Material[]; // populated
  print: {
    bleedMm: number;
    safeMm: number;
    dpi: number;
    shape: 'rect' | 'rounded' | 'circle';
    cornerRadiusMm: number;
    allowedFonts: string[];
    minFontSizePt: number;
    maxFontSizePt: number;
  };
  supportsDesigner: boolean;
  supportsUpload: boolean;
  supportsVariableData: boolean;
  leadTimeDays: number;
  isActive: boolean;
  /** "from" price for listing cards (min qty, default size, cheapest options), minor units incl. tax */
  fromPrice?: number;
}
export interface DiscountTier {
  minQty: number;
  maxQty?: number;
  percent: number;
}
/** GET /products/:slug */
export interface ProductDetail {
  product: Product;
  attributes: ProductAttribute[];
  templates: TemplateSummary[];
  discountTiers: DiscountTier[];
  tax: { rate: number; label: string };
}

/* ---------------- Pricing ---------------- */
export interface QuoteRequest {
  productId: ID;
  widthMm: number;
  heightMm: number;
  quantity: number;
  materialId?: ID;
  finishId?: ID;
  options?: Record<string, string | number | boolean>;
}
export interface PriceQuote {
  productId: ID;
  currency: string;
  quantity: number;
  widthMm: number;
  heightMm: number;
  areaSqCm: number;
  unit: { base: number; material: number; finish: number; options: number; subtotal: number };
  setupFee: number;
  optionsPerOrder: number;
  subtotal: number; // ex tax, before discount
  discount: { percent: number; amount: number; tier?: DiscountTier; nextTier?: DiscountTier & { unitsAway: number } };
  net: number; // subtotal - discount (ex tax)
  tax: { rate: number; label: string; amount: number };
  total: number; // net + tax (tax inclusive)
  unitPrice: number; // net / quantity (ex tax)
  unitPriceInclTax: number;
  material?: { id: ID; name: string };
  finish?: { id: ID; name: string };
  options: { key: string; label: string; valueLabel: string; perUnit: number; perOrder: number }[];
  lines: { label: string; amount: number }[];
}

/* ---------------- Designs ---------------- */
export type ElementType = 'text' | 'image' | 'shape';
export interface DesignElement {
  id: string;
  type: ElementType;
  name?: string;
  x: number; // mm, top-left of UNROTATED box, origin = trim top-left
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees about the box centre
  opacity?: number;
  locked?: boolean;
  zIndex?: number;
  // text
  text?: string; // may contain {{placeholder}}
  fontFamily?: string;
  fontWeight?: 400 | 700;
  fontSize?: number; // pt
  fill?: string;
  align?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  letterSpacing?: number; // pt
  lineHeight?: number;
  fit?: 'none' | 'shrink';
  minFontSize?: number;
  maxFontSize?: number;
  textTransform?: 'none' | 'uppercase';
  // image
  artworkFile?: ID;
  imageFit?: 'contain' | 'cover' | 'stretch';
  // shape
  shape?: 'rect' | 'ellipse';
  stroke?: string;
  strokeWidth?: number; // mm
  cornerRadius?: number; // mm
}
export interface Design {
  _id: ID;
  owner: ID;
  product: ID | Product;
  template?: ID;
  name: string;
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  safeMm: number;
  background: string;
  elements: DesignElement[];
  placeholders: string[];
  configuration?: Partial<QuoteRequest>;
  thumbnailUrl?: string; // signed
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface DesignInput {
  productId: ID;
  templateId?: ID;
  name: string;
  widthMm: number;
  heightMm: number;
  background: string;
  elements: DesignElement[];
  configuration?: Partial<QuoteRequest>;
}
export interface TemplateSummary {
  _id: ID;
  name: string;
  product: ID;
  description?: string;
  widthMm: number;
  heightMm: number;
  thumbnail?: string;
  placeholders: string[];
}
export interface Template extends TemplateSummary {
  background: string;
  elements: DesignElement[];
  isActive: boolean;
}

/* ---------------- Uploads ---------------- */
export interface ArtworkFile {
  _id: ID;
  originalName: string;
  mimeType: string;
  kind: 'png' | 'jpg' | 'svg' | 'pdf' | 'ai' | 'csv';
  purpose: 'design-asset' | 'print-ready' | 'csv';
  sizeBytes: number;
  checksum: string;
  preview: { supported: boolean; widthPx?: number; heightPx?: number; note?: string };
  meta: { widthPx?: number; heightPx?: number; dpi?: number; pageCount?: number; pageWidthMm?: number; pageHeightMm?: number };
  warnings: string[];
  previewUrl?: string; // signed, short-lived
  createdAt: string;
}

/* ---------------- CSV / variable data ---------------- */
export type CsvJobStatus = 'uploaded' | 'validated' | 'queued' | 'processing' | 'completed' | 'failed';
export interface CsvJob {
  _id: ID;
  status: CsvJobStatus;
  originalName: string;
  columns: string[];
  placeholders: string[];
  mapping: Record<string, string>;
  suggestedMapping?: Record<string, string>;
  uniqueColumn?: string;
  requiredPlaceholders: string[];
  stats: { total: number; valid: number; invalid: number; duplicates: number; missing: number; overflow: number; generated: number };
  progress: number;
  design?: ID;
  order?: ID;
  orderItem?: ID;
  error?: string;
  hasZip?: boolean;
  createdAt: string;
}
export interface CsvRowIssue {
  field?: string;
  code: 'MISSING_VALUE' | 'DUPLICATE' | 'TEXT_OVERFLOW' | 'TOO_LONG' | 'INVALID_CHARACTERS' | 'RENDER_FAILED';
  message: string;
}
export interface CsvRow {
  _id: ID;
  rowIndex: number;
  data: Record<string, string>;
  status: 'pending' | 'valid' | 'invalid' | 'generated' | 'failed';
  issues: CsvRowIssue[];
  warnings: string[];
  fit: Record<string, number>;
}

/* ---------------- Orders ---------------- */
export type OrderStatus = 'QUOTE' | 'ORDER' | 'ARTWORK' | 'PROOF' | 'PRODUCTION' | 'COMPLETED' | 'CANCELLED';
export const PIPELINE: OrderStatus[] = ['QUOTE', 'ORDER', 'ARTWORK', 'PROOF', 'PRODUCTION', 'COMPLETED'];
export type PaymentStatus = 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
export type ProofState = 'none' | 'pending' | 'approved' | 'changes_requested';

export interface OrderItemInput {
  productId: ID;
  widthMm: number;
  heightMm: number;
  quantity: number;
  materialId?: ID;
  finishId?: ID;
  options?: Record<string, string | number | boolean>;
  /** exactly one artwork source: a saved design OR uploaded print-ready file(s) */
  designId?: ID;
  artworkFileIds?: ID[];
  csvJobId?: ID;
}
export interface CreateOrderInput {
  items: OrderItemInput[];
  customerDetails: { name: string; email: string; phone?: string; company?: string; address: Address };
  notes?: string;
}
export interface OrderItem {
  _id: ID;
  order: ID;
  lineNumber: number;
  product: ID;
  productSnapshot: { name: string; slug: string; categorySlug: string; categoryName: string; bleedMm: number; safeMm: number; dpi: number };
  configuration: {
    widthMm: number;
    heightMm: number;
    quantity: number;
    material?: ID;
    materialName?: string;
    finish?: ID;
    finishName?: string;
    options: Record<string, unknown>;
    optionLabels: Record<string, string>;
  };
  pricing: PriceQuote;
  lineTotal: number;
  artworkSource: 'designer' | 'upload' | 'none';
  design?: ID;
  artworkFiles: ID[];
  csvJob?: ID;
  proof?: ID;
  proofState: ProofState;
  approvedProofVersion?: ID;
  previewUrl?: string; // signed preview of latest proof/design
}
export interface StatusHistoryEntry {
  from?: OrderStatus | null;
  to: OrderStatus;
  by?: ID;
  byRole?: 'customer' | 'admin' | 'system';
  note?: string;
  at: string;
}
export interface Order {
  _id: ID;
  orderNumber: string;
  customer: ID | Pick<User, 'id' | 'name' | 'email'> & { _id?: ID };
  status: OrderStatus;
  statusHistory: StatusHistoryEntry[];
  paymentStatus: PaymentStatus;
  currency: string;
  totals: { subtotal: number; discount: number; net: number; tax: number; total: number; taxRate: number; taxLabel: string };
  itemCount: number;
  categorySlugs: string[];
  customerDetails: CreateOrderInput['customerDetails'];
  notes?: string;
  reorderOf?: ID;
  productionReady: boolean;
  paidAt?: string;
  completedAt?: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
  items?: OrderItem[];
  invoice?: { _id: ID; invoiceNumber: string } | null;
  /** admin only: allowed next statuses from pipeline service */
  allowedTransitions?: OrderStatus[];
}

/* ---------------- Payments ---------------- */
export interface CheckoutSession {
  url: string;
  sessionId: string;
}

/* ---------------- Proofs ---------------- */
export type ProofStatus = 'draft' | 'awaiting_customer' | 'changes_requested' | 'approved';
export interface ProofVersion {
  _id: ID;
  version: number;
  source: 'designer' | 'upload' | 'csv';
  status: 'pending' | 'approved' | 'changes_requested' | 'superseded';
  checksum: string;
  notes?: string;
  createdBy: ID;
  createdAt: string;
  decidedAt?: string;
  supersededBy?: ID;
  previewUrl?: string; // signed watermarked PNG
  proofPdfUrl?: string; // signed watermarked PDF
}
export interface ProofApproval {
  _id: ID;
  proofVersion: ID;
  version: number;
  approvedBy: ID;
  approvedByName: string;
  approvedByEmail: string;
  approvedAt: string;
  method: 'customer' | 'reorder_carryover';
  checksum: string;
  ip?: string;
}
export interface ProofComment {
  _id: ID;
  proofVersion: ID;
  version: number;
  kind: 'change_request' | 'comment';
  authorRole: 'customer' | 'admin';
  authorName: string;
  message: string;
  status: 'open' | 'resolved';
  createdAt: string;
}
export interface Proof {
  _id: ID;
  order: ID | Pick<Order, '_id' | 'orderNumber' | 'status'>;
  orderItem: ID | Pick<OrderItem, '_id' | 'lineNumber' | 'productSnapshot' | 'configuration'>;
  customer: ID;
  status: ProofStatus;
  currentVersion: number;
  latestVersion?: ID;
  approvedVersion?: ID;
  /** signed preview URL of the latest version (list endpoint) */
  latestPreviewUrl?: string;
  versions?: ProofVersion[];
  approvals?: ProofApproval[];
  comments?: ProofComment[];
  updatedAt: string;
}

/* ---------------- Production ---------------- */
export interface ProductionFile {
  _id: ID;
  order: ID;
  orderItem: ID;
  proofVersion: ID;
  kind: 'print_pdf' | 'print_png' | 'vdp_zip' | 'vdp_pdf' | 'job_ticket';
  fileName: string;
  sizeBytes: number;
  dpi?: number;
  bleedMm?: number;
  widthMm?: number;
  heightMm?: number;
  pageCount?: number;
  notes?: string;
  generatedAt: string;
  downloadCount: number;
}
export interface ProductionStatus {
  orderId: ID;
  productionReady: boolean;
  items: { orderItemId: ID; lineNumber: number; productName: string; proofState: ProofState; locked: boolean; reason?: string; files: ProductionFile[] }[];
}

/* ---------------- Invoices / notifications / reports ---------------- */
export interface Invoice {
  _id: ID;
  invoiceNumber: string;
  order: ID | Pick<Order, '_id' | 'orderNumber'>;
  issuedAt: string;
  status: 'draft' | 'paid' | 'void';
  currency: string;
  lines: { description: string; quantity: number; unitAmount: number; discountAmount: number; lineAmount: number; taxAmount: number; accountCode: string; taxType: string }[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  taxRate: number;
  taxLabel: string;
}
export interface Notification {
  _id: ID;
  type: string;
  title: string;
  message: string;
  link?: string;
  readAt?: string;
  createdAt: string;
}
export interface ReportSummary {
  range: { from: string; to: string };
  totals: { orders: number; paidOrders: number; revenue: number; tax: number; averageOrderValue: number; itemsProduced: number; customers: number };
  byStatus: { status: OrderStatus; count: number }[];
  byCategory: { categorySlug: string; categoryName: string; orders: number; items: number; quantity: number; revenue: number; completedItems: number }[];
  revenueByDay: { date: string; revenue: number; orders: number }[];
  topProducts: { productId: ID; name: string; quantity: number; revenue: number }[];
}
export interface AdminOverview {
  counts: Record<OrderStatus, number> & { archived: number };
  awaitingProof: number;
  readyForProduction: number;
  revenue30d: number;
  orders30d: number;
  customers: number;
  recentOrders: Order[];
}
export interface GalleryItem {
  id: string;
  title: string;
  categorySlug: string;
  image: string;
  client?: string;
  description?: string;
  specs?: string[];
}
export interface AuditLogEntry {
  _id: ID;
  actor?: { _id: ID; name: string; email: string } | ID;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: ID;
  summary?: string;
  createdAt: string;
}
