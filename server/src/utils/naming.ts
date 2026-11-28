/**
 * Production file naming convention required by the PRD:
 *   OrderID_ProductType_Date_Output
 * Files are grouped in order-based directories: production/<OrderNumber>/...
 */
export function slugPart(input: string) {
  return input.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toUpperCase();
}

export function productionFileName(opts: {
  orderNumber: string;
  productType: string;
  date?: Date;
  output: string; // e.g. PRINT-PDF, PRINT-PNG, VDP-ZIP, ITEM1-ROW0004
  ext: string;
}) {
  const d = opts.date ?? new Date();
  const date = d.toISOString().slice(0, 10).replace(/-/g, '');
  return `${slugPart(opts.orderNumber)}_${slugPart(opts.productType)}_${date}_${slugPart(opts.output)}.${opts.ext}`;
}

export const orderDirectory = (orderNumber: string) => `orders/${slugPart(orderNumber)}`;
