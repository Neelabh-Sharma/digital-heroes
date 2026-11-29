/**
 * Designer deep link (docs/BUILD_CONTRACT.md):
 *   /designer/<productSlug>?w=<mm>&h=<mm>&qty=<n>&material=<id>&finish=<id>&opts=<base64url(JSON)>&template=<id>&design=<id>
 */
export type OptionValues = Record<string, string | number | boolean>;

export interface DesignerDeepLink {
  widthMm?: number;
  heightMm?: number;
  quantity?: number;
  materialId?: string;
  finishId?: string;
  options?: OptionValues;
  templateId?: string;
  designId?: string;
}

export function base64UrlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const num = (v: string | null) => {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};
const id = (v: string | null) => (v && /^[a-zA-Z0-9_-]{1,64}$/.test(v) ? v : undefined);

export function parseDeepLink(sp: URLSearchParams): DesignerDeepLink {
  let options: OptionValues | undefined;
  const raw = sp.get('opts');
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(base64UrlDecode(raw));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        options = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (['string', 'number', 'boolean'].includes(typeof v)) options[k] = v as string | number | boolean;
      }
    } catch {
      options = undefined; // malformed link - fall back to product defaults
    }
  }
  return {
    widthMm: num(sp.get('w')),
    heightMm: num(sp.get('h')),
    quantity: num(sp.get('qty')),
    materialId: id(sp.get('material')),
    finishId: id(sp.get('finish')),
    options,
    templateId: id(sp.get('template')),
    designId: id(sp.get('design')),
  };
}

export function buildDeepLink(slug: string, l: DesignerDeepLink): string {
  const sp = new URLSearchParams();
  if (l.widthMm) sp.set('w', String(l.widthMm));
  if (l.heightMm) sp.set('h', String(l.heightMm));
  if (l.quantity) sp.set('qty', String(l.quantity));
  if (l.materialId) sp.set('material', l.materialId);
  if (l.finishId) sp.set('finish', l.finishId);
  if (l.options && Object.keys(l.options).length) sp.set('opts', base64UrlEncode(JSON.stringify(l.options)));
  if (l.templateId) sp.set('template', l.templateId);
  if (l.designId) sp.set('design', l.designId);
  const q = sp.toString();
  return `/designer/${slug}${q ? `?${q}` : ''}`;
}
