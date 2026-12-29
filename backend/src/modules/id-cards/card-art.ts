import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { create } from 'qrcode';
import { FONT } from '../../infrastructure/fonts';

/** Draws ID cards from the design in docs/design/id-card. Portrait, the size of a bank card, 638 by 1012 at 300 dots per inch. */
export const CARD = { width: 638, height: 1012 };
/** Twice the usual card printer's detail, so the small text and the QR code stay sharp. */
const SCALE = 2;
const GREEN = '#194332';
const GOLD = '#D3A014';
/** Named in full for the same reason as the fonts. Source and built code sit equally deep, so one path fits both. */
const ART = {
  'logo.png': path.join(__dirname, '../../../assets/id-card/logo.png'),
  'back.png': path.join(__dirname, '../../../assets/id-card/back.png'),
};

export interface CardContents { name: string; staffNumber: string; position: string | null; department: string; checkUrl: string; face: Buffer }
export type Side = 'FRONT' | 'BACK';
interface Template { label: string; front: (c: CardContents) => Buffer; back: () => Buffer }

/** Noto Sans steps in for letters Outfit doesn't have, such as the dotted ones in Yoruba and Igbo names. */
const FONTS = {
  loadSystemFonts: false, defaultFontFamily: 'Outfit',
  fontFiles: Object.values(FONT),
};
const asset = (() => {
  const seen = new Map<string, Buffer>();
  return (name: keyof typeof ART) => seen.get(name) ?? (seen.set(name, readFileSync(ART[name])), seen.get(name)!);
})();
/** One font for the whole line, so a name is never half in one style and half in another. */
const family = (s: string) => (/[\u0300-\u036F\u1E00-\u1EFF]/.test(s.normalize('NFC')) ? 'Noto Sans' : 'Outfit');
const uri = (b: Buffer, type: string) => `data:image/${type};base64,${b.toString('base64')}`;
const safe = (s: string) => s.normalize('NFC').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${CARD.width}" height="${CARD.height}" viewBox="0 0 ${CARD.width} ${CARD.height}">${body}</svg>`;
const draw = (body: string) => Buffer.from(new Resvg(svg(body), { font: FONTS, fitTo: { mode: 'width', value: CARD.width * SCALE } }).render().asPng());

const textWidth = (text: string, size: number, weight: number) => new Resvg(svg(`<text y="100" font-family="${family(text)}" font-size="${size}" font-weight="${weight}">${safe(text)}</text>`), { font: FONTS }).getBBox()?.width ?? 0;

/** Largest size that fits on one line. If that is too small to read, the text goes over two lines. */
export function fit(text: string, max: number, size: number, smallest: number, weight: number): { lines: string[]; size: number } {
  const wide = textWidth(text, size, weight);
  if (wide <= max) return { lines: [text], size };
  const shrunk = (size * max) / wide;
  if (shrunk >= smallest || !text.trim().includes(' ')) return { lines: [text], size: shrunk };
  const words = text.trim().split(/\s+/);
  // The break that leaves the two lines closest in length.
  const cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
  const longest = (l: string[]) => Math.max(...l.map((x) => x.length));
  const lines = cuts.reduce((a, b) => (longest(b) < longest(a) ? b : a));
  const widest = Math.max(...lines.map((l) => textWidth(l, size, weight)));
  return { lines, size: Math.min(size, (size * max) / widest) };
}

/** Whole printer dots per square, so no edge is smudged and every phone can read it. */
function qr(text: string, centreX: number, top: number, size: number) {
  const { modules } = create(text, { errorCorrectionLevel: 'M' });
  const unit = Math.floor((size * SCALE) / modules.size) / SCALE;
  const x = Math.round(centreX - (unit * modules.size) / 2);
  let d = '';
  for (let r = 0; r < modules.size; r++) for (let c = 0; c < modules.size; c++) if (modules.get(r, c)) d += `M${x + c * unit} ${top + r * unit}h${unit}v${unit}h-${unit}z`;
  return `<path d="${d}" fill="${GREEN}" shape-rendering="crispEdges"/>`;
}

function koreFront(c: CardContents) {
  const mid = CARD.width / 2;
  const name = fit(c.name, 560, 32, 25, 600);
  const role = c.position ? fit(c.position, 540, 25, 19, 400) : { lines: [], size: 25 };
  const dept = fit(c.department, 480, 29, 20, 300);
  const nameTop = 452;
  const nameLine = name.size * 1.15;
  const roleY = nameTop + (name.lines.length - 1) * nameLine + 34;
  const roleLine = role.size * 1.15;
  const idY = roleY + (role.lines.length ? (role.lines.length - 1) * roleLine + 33 : 2);
  const deptWidth = Math.max(...dept.lines.map((l) => textWidth(l, dept.size, 300)));
  const deptY = idY + 43;
  const deptX = mid - (deptWidth + 38) / 2;
  const lines = (l: string[], x: number, y: number, step: number) => l.map((t, i) => `<tspan x="${x}" y="${y + i * step}">${safe(t)}</tspan>`).join('');
  const qrTop = Math.round(Math.max(578, deptY + (dept.lines.length - 1) * dept.size * 1.1 + 32));
  // Long details push the code down, so it gives up a little size to stay clear of the logo.
  const qrSize = Math.min(244, 880 - qrTop);
  return draw(`
    <defs>
      <pattern id="people" width="47" height="47" patternUnits="userSpaceOnUse" patternTransform="translate(8 14) rotate(-25)">
        <g fill="none" stroke="#465A2B" stroke-width="2.3" transform="translate(23.5 13) scale(.87)">
          <circle r="7.3"/><path d="M-14.5 21c0-5.6 6.6-8.4 14.5-8.4S14.5 15.4 14.5 21c0 2.6-1.9 4.2-4.4 4.2h-20.2c-2.5 0-4.4-1.6-4.4-4.2z"/>
        </g>
      </pattern>
      <linearGradient id="soft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F8F8F7"/><stop offset="1" stop-color="#FFFFFF"/></linearGradient>
      <clipPath id="round"><circle cx="${mid}" cy="284" r="105"/></clipPath>
    </defs>
    <rect width="100%" height="100%" fill="#FFFFFF"/>
    <rect y="298" width="100%" height="200" fill="url(#soft)"/>
    <rect width="100%" height="298" fill="${GREEN}"/><rect width="100%" height="298" fill="url(#people)"/>
    <rect y="296" width="100%" height="4" fill="${GOLD}"/>
    <circle cx="${mid}" cy="284" r="107" fill="#FFFFFF"/>
    <image x="${mid - 105}" y="179" width="210" height="210" clip-path="url(#round)" xlink:href="${uri(c.face, 'jpeg')}"/>
    <circle cx="${mid}" cy="284" r="106" fill="none" stroke="${GOLD}" stroke-width="4"/>
    <g font-family="Outfit" text-anchor="middle">
      <text font-family="${family(c.name)}" font-size="${name.size}" font-weight="600" fill="#191D31">${lines(name.lines, mid, nameTop, nameLine)}</text>
      <text font-family="${family(c.position ?? '')}" font-size="${role.size}" fill="${GREEN}">${lines(role.lines, mid, roleY, roleLine)}</text>
      <text x="${mid}" y="${idY}" font-size="22" fill="#4A4D57">${safe(c.staffNumber)}</text>
    </g>
    <g fill="none" stroke="#3FA97E" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" transform="translate(${deptX} ${deptY - 24}) scale(1.17)">
      <path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><path d="m9 12 2 2 4-4"/>
    </g>
    <text font-family="${family(c.department)}" font-size="${dept.size}" font-weight="300" fill="#3FA97E">${lines(dept.lines, deptX + 38, deptY, dept.size * 1.1)}</text>
    ${qr(c.checkUrl, mid, qrTop, qrSize)}
    <image x="36" y="896" width="112" height="${(112 * 227) / 520}" xlink:href="${uri(asset('logo.png'), 'png')}"/>
    <text x="172" y="936" font-family="Outfit" font-size="19.5" fill="${GREEN}"><tspan fill="${GOLD}">Stop</tspan> food waste. <tspan fill="${GOLD}">Start</tspan> direct trade</text>
    <rect x="1.5" y="1.5" width="${CARD.width - 3}" height="${CARD.height - 3}" rx="36" fill="none" stroke="${GOLD}" stroke-width="3"/>`);
}

/** Add a design here and it can be chosen when making a card. */
export const TEMPLATES: Record<string, Template> = {
  'kore-standard': { label: 'Korè staff card', front: koreFront, back: () => draw(`<rect width="100%" height="100%" fill="${GREEN}"/><image width="${CARD.width}" height="${CARD.height}" xlink:href="${uri(asset('back.png'), 'png')}"/>`) },
};
export const DEFAULT_TEMPLATE = 'kore-standard';
