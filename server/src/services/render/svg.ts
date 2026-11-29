/**
 * SVG back-end. Page units are millimetres (viewBox in design mm with the trim origin at 0,0), so
 * the document has a true physical size and sharp/librsvg can rasterise it at any DPI via `density`.
 * No user-provided string is ever echoed into markup except through escaping / numeric formatting.
 */
import type { RenderAsset } from './assets';
import { svgColor } from './color';
import { toSvgD, type Matrix } from './paths';
import type { DrawItem, Scene } from './scene';
import { round } from './units';

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml' };

const fmtMatrix = (m: Matrix) => `matrix(${m.map((v) => round(v, 5)).join(' ')})`;
const isIdentity = (m: Matrix) => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;

function dataUri(asset: RenderAsset) {
  return `data:${MIME[asset.kind]};base64,${asset.buffer.toString('base64')}`;
}

function itemSvg(item: DrawItem, idx: number): string {
  const tr = isIdentity(item.matrix) ? '' : ` transform="${fmtMatrix(item.matrix)}"`;
  const op = item.opacity < 1 ? ` opacity="${round(item.opacity, 3)}"` : '';
  if (item.kind === 'path') {
    const fill = item.fill ? svgColor(item.fill) : 'none';
    const fillOp = item.fill && item.fill.a < 1 ? ` fill-opacity="${round(item.fill.a, 3)}"` : '';
    const stroke = item.stroke && item.strokeWidth > 0 ? ` stroke="${svgColor(item.stroke)}" stroke-width="${round(item.strokeWidth, 4)}"` : '';
    const dash = item.dash && stroke ? ` stroke-dasharray="${item.dash.map((d) => round(d, 3)).join(' ')}"` : '';
    const rule = item.evenOdd ? ' fill-rule="evenodd"' : '';
    return `<path d="${toSvgD(item.cmds)}" fill="${fill}"${fillOp}${rule}${stroke}${dash}${tr}${op}/>`;
  }
  const { rect } = item;
  const clipId = `c${idx}`;
  const clip = item.clip ? `<clipPath id="${clipId}"><rect x="0" y="0" width="${round(item.boxW)}" height="${round(item.boxH)}"/></clipPath>` : '';
  const img = `<image x="${round(rect.x)}" y="${round(rect.y)}" width="${round(rect.w)}" height="${round(rect.h)}" preserveAspectRatio="none" xlink:href="${dataUri(item.asset)}"${item.clip ? ` clip-path="url(#${clipId})"` : ''}/>`;
  return `<g${tr}${op}>${clip}${img}</g>`;
}

export function sceneToSvg(scene: Scene, extra: DrawItem[] = []): string {
  const g = scene.geometry;
  const vb = [-g.originX, -g.originY, g.pageW, g.pageH].map((v) => round(v, 4)).join(' ');
  const body = [...scene.items, ...extra].map(itemSvg).join('\n');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" ` +
    `width="${round(g.pageW, 4)}mm" height="${round(g.pageH, 4)}mm" viewBox="${vb}">\n${body}\n</svg>\n`
  );
}
