/**
 * Content sniffing for artwork uploads (never trust the extension or the browser's MIME type)
 * and a strict SVG safety check. SVGs that contain active content are REJECTED, not "cleaned",
 * so the stored original is exactly what was checked.
 */
export type SniffedKind = 'png' | 'jpg' | 'svg' | 'pdf' | 'ps';

export function sniff(buf: Buffer): SniffedKind | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  const head = buf.subarray(0, 1024).toString('latin1');
  // PDF spec allows junk before the header within the first 1024 bytes
  if (head.includes('%PDF-')) return 'pdf';
  if (head.startsWith('%!PS-Adobe') || head.startsWith('\xC5\xD0\xD3\xC6')) return 'ps';
  if (looksLikeSvg(buf)) return 'svg';
  return null;
}

function looksLikeSvg(buf: Buffer) {
  if (buf.includes(0)) return false; // binary
  let text = buf.subarray(0, 8192).toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  text = text.trimStart();
  // strip XML declaration, comments and doctype before the root element
  text = text.replace(/^<\?xml[\s\S]*?\?>\s*/i, '');
  for (let i = 0; i < 20; i++) {
    const before = text;
    text = text.replace(/^<!--[\s\S]*?-->\s*/, '').replace(/^<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>\s*/i, '');
    if (before === text) break;
  }
  return /^<svg[\s>]/i.test(text);
}

/** Returns a list of reasons the SVG is unsafe (empty = acceptable). */
export function svgSecurityProblems(svg: string): string[] {
  const problems: string[] = [];
  const check = (re: RegExp, msg: string) => {
    if (re.test(svg)) problems.push(msg);
  };
  check(/<\s*script\b/i, 'contains <script>');
  check(/<\s*foreignObject\b/i, 'contains <foreignObject>');
  check(/<\s*(iframe|embed|object|audio|video|canvas|handler|listener)\b/i, 'contains embedded active content');
  check(/\son[a-z]+\s*=/i, 'contains event handler attributes (on*)');
  check(/javascript\s*:/i, 'contains javascript: URLs');
  check(/vbscript\s*:|data\s*:\s*text\/html/i, 'contains script URLs');
  check(/<!ENTITY/i, 'declares XML entities');
  check(/@import/i, 'imports external stylesheets');
  check(/<\s*set\b[^>]*attributeName\s*=\s*["']?(href|xlink:href)/i, 'animates link targets');
  // Every href must be an internal fragment or an inline raster image.
  for (const m of svg.matchAll(/(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gis)) {
    const v = m[2].trim();
    if (!(v.startsWith('#') || /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(v))) {
      problems.push('references external resources');
      break;
    }
  }
  for (const m of svg.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gis)) {
    const v = m[2].trim();
    if (!(v.startsWith('#') || /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(v))) {
      problems.push('references external resources via url()');
      break;
    }
  }
  return [...new Set(problems)];
}
