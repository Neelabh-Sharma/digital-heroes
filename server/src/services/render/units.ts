/** Unit helpers. Design space is millimetres; font sizes / letter spacing are points. */
export const MM_PER_PT = 25.4 / 72;
export const PT_PER_MM = 72 / 25.4;
export const MM_PER_INCH = 25.4;

export const ptToMm = (pt: number) => pt * MM_PER_PT;
export const mmToPt = (mm: number) => mm * PT_PER_MM;
/** Pixel count for a length in mm at a given resolution (rounded like librsvg does). */
export const mmToPx = (mm: number, dpi: number) => Math.round((mm / MM_PER_INCH) * dpi);

/** Round to a fixed number of decimals (keeps SVG/PDF output compact and deterministic). */
export const round = (n: number, d = 3) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};
