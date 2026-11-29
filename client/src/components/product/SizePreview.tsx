import { motion } from 'framer-motion';
import type { Product } from '@/types/api';

/**
 * Technical drawing of the configured piece: trim box to scale, dashed bleed and safe lines,
 * dimension arrows in mm. Purely illustrative - production files are generated server-side.
 */
export function SizePreview({ product, widthMm, heightMm, swatch, className }: { product: Product; widthMm: number; heightMm: number; swatch?: string; className?: string }) {
  const W = 320;
  const H = 220;
  const pad = 46;
  const valid = Number.isFinite(widthMm) && Number.isFinite(heightMm) && widthMm > 0 && heightMm > 0;
  const w = valid ? widthMm : product.dimensions.defaultWidthMm;
  const h = valid ? heightMm : product.dimensions.defaultHeightMm;
  const scale = Math.min((W - pad * 2) / w, (H - pad * 2) / h);
  const bw = w * scale;
  const bh = h * scale;
  const x = (W - bw) / 2;
  const y = (H - bh) / 2;
  const bleed = product.print.bleedMm * scale;
  const safe = product.print.safeMm * scale;
  const shape = product.print.shape;
  const r = shape === 'circle' ? Math.min(bw, bh) / 2 : shape === 'rounded' ? Math.min(product.print.cornerRadiusMm * scale, Math.min(bw, bh) / 2) : 0;
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  const spring = { type: 'spring' as const, stiffness: 220, damping: 26 };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} role="img" aria-label={`Size preview ${fmt(w)} by ${fmt(h)} millimetres`}>
      <defs>
        <pattern id="sp-grid" width="10" height="10" patternUnits="userSpaceOnUse">
          <path d="M10 0H0V10" fill="none" stroke="#141A26" strokeOpacity=".07" strokeWidth=".6" />
        </pattern>
        <marker id="sp-arrow" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0L8 4L0 8z" fill="#C8642D" />
        </marker>
      </defs>
      <rect width={W} height={H} fill="url(#sp-grid)" />
      {/* bleed */}
      <motion.rect initial={false} animate={{ x: x - bleed, y: y - bleed, width: bw + bleed * 2, height: bh + bleed * 2, rx: r ? r + bleed : 0 }} transition={spring} fill="none" stroke="#C8642D" strokeOpacity=".55" strokeDasharray="3 3" strokeWidth=".8" />
      {/* trim */}
      <motion.rect
        initial={false}
        animate={{ x, y, width: bw, height: bh, rx: r }}
        transition={spring}
        fill={swatch || '#FBF9F5'}
        stroke="#141A26"
        strokeWidth="1.2"
        style={{ filter: 'drop-shadow(0 6px 10px rgba(20,26,38,.18))' }}
      />
      {/* safe */}
      <motion.rect initial={false} animate={{ x: x + safe, y: y + safe, width: Math.max(0, bw - safe * 2), height: Math.max(0, bh - safe * 2), rx: r ? Math.max(0, r - safe) : 0 }} transition={spring} fill="none" stroke="#1F4D3A" strokeOpacity=".6" strokeDasharray="1.5 2.5" strokeWidth=".8" />
      {/* dimension lines */}
      <motion.line initial={false} animate={{ x1: x, x2: x + bw, y1: y - bleed - 14, y2: y - bleed - 14 }} transition={spring} stroke="#C8642D" strokeWidth="1" markerStart="url(#sp-arrow)" markerEnd="url(#sp-arrow)" />
      <motion.line initial={false} animate={{ x1: x + bw + bleed + 14, x2: x + bw + bleed + 14, y1: y, y2: y + bh }} transition={spring} stroke="#C8642D" strokeWidth="1" markerStart="url(#sp-arrow)" markerEnd="url(#sp-arrow)" />
      <text x={W / 2} y={y - bleed - 19} textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="9.5" fill="#141A26">
        {fmt(w)} mm
      </text>
      <text x={x + bw + bleed + 20} y={H / 2} fontFamily="JetBrains Mono, monospace" fontSize="9.5" fill="#141A26" dominantBaseline="middle" transform={`rotate(90 ${x + bw + bleed + 20} ${H / 2})`} textAnchor="middle">
        {fmt(h)} mm
      </text>
      {/* legend */}
      <g fontFamily="JetBrains Mono, monospace" fontSize="7.5" fill="#6B7385">
        <line x1="10" y1={H - 12} x2="22" y2={H - 12} stroke="#C8642D" strokeDasharray="3 3" />
        <text x="26" y={H - 9.5}>BLEED {product.print.bleedMm}MM</text>
        <line x1="100" y1={H - 12} x2="112" y2={H - 12} stroke="#1F4D3A" strokeDasharray="1.5 2.5" />
        <text x="116" y={H - 9.5}>SAFE {product.print.safeMm}MM</text>
        <text x={W - 10} y={H - 9.5} textAnchor="end">
          {product.print.dpi} DPI
        </text>
      </g>
    </svg>
  );
}
