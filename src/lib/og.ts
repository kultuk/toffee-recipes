// Link-preview images (og:image), 1200×630.
// With a photo: the photo with the logo in the bottom right and the recipe name beside it.
// Without: the logo, the site name under it, and the recipe name (if any) under that, in the Toffee font.
import sharp from 'sharp';
import opentype from 'opentype.js';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const W = 1200, H = 630, MARGIN = 32;
const INK = '#1c1917', PAPER = '#fbf6ee';
const SITE_NAME = 'המתכונים של טופי';
const LOGO = resolve('src/images/logo.png');
const fontFile = readFileSync(resolve('src/fonts/Toffee-Regular.ttf'));
const font = opentype.parse(fontFile.buffer.slice(fontFile.byteOffset, fontFile.byteOffset + fontFile.byteLength));

// opentype.js lays glyphs out left to right: put Hebrew in visual order,
// keeping runs of digits and Latin letters as they are
function visual(text: string): string {
  const flip: Record<string, string> = { '(': ')', ')': '(' };
  return (text.match(/[0-9A-Za-z.,%/]+|[^0-9A-Za-z.,%/]+/g) ?? [])
    .map((run) => (/^[0-9A-Za-z.,%/]+$/.test(run) ? run : [...run].reverse().map((c) => flip[c] ?? c).join('')))
    .reverse()
    .join('');
}

// SVG path data (opentype.js's own toPathData turns some numbers, like 9.000000000000002, into NaN)
function pathData(path: opentype.Path): string {
  const n = (v: number) => String(Math.round(v * 10) / 10);
  return path.commands.map((c) => {
    switch (c.type) {
      case 'M': case 'L': return `${c.type}${n(c.x)} ${n(c.y)}`;
      case 'Q': return `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
      case 'C': return `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
      default: return 'Z';
    }
  }).join('');
}

// Text as an SVG path at the origin, shrunk to fit maxWidth; box is its ink bounds
function shape(text: string, size: number, maxWidth: number) {
  let path = font.getPath(visual(text), 0, 0, size);
  let box = path.getBoundingBox();
  if (box.x2 - box.x1 > maxWidth) {
    path = font.getPath(visual(text), 0, 0, (size * maxWidth) / (box.x2 - box.x1));
    box = path.getBoundingBox();
  }
  return { d: pathData(path), box, width: box.x2 - box.x1, height: box.y2 - box.y1 };
}

// A line of text, centered horizontally, its top at `top`
function textLine(text: string, size: number, top: number) {
  const t = shape(text, size, W - 4 * MARGIN);
  const dx = (W - t.width) / 2 - t.box.x1;
  const dy = top - t.box.y1;
  return { svg: `<path transform="translate(${dx.toFixed(1)} ${dy.toFixed(1)})" d="${t.d}"/>`, height: t.height };
}

async function logo(height: number) {
  return sharp(LOGO).resize({ height }).toBuffer({ resolveWithObject: true });
}

async function withPhoto(photo: string | Buffer, recipe?: string): Promise<Buffer> {
  const l = await logo(190);
  const logoLeft = W - MARGIN - l.info.width, logoTop = H - MARGIN - l.info.height;
  const layers: sharp.OverlayOptions[] = [{ input: l.data, left: logoLeft, top: logoTop }];
  if (recipe) {
    // The recipe name on a paper label with an ink border, just left of the logo,
    // level with the dog's face
    const padX = 28, padY = 20, border = 5, gap = 16;
    const t = shape(recipe, 64, logoLeft - gap - MARGIN - 2 * padX);
    const w = Math.round(t.width + 2 * padX), h = Math.round(t.height + 2 * padY);
    const x = logoLeft - gap - w, y = Math.round(logoTop + l.info.height * 0.62 - h / 2);
    const dx = padX - t.box.x1, dy = padY - t.box.y1;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
      <rect x="${border / 2}" y="${border / 2}" width="${w - border}" height="${h - border}" fill="${PAPER}" stroke="${INK}" stroke-width="${border}"/>
      <path fill="${INK}" transform="translate(${dx.toFixed(1)} ${dy.toFixed(1)})" d="${t.d}"/></svg>`;
    layers.push({ input: Buffer.from(svg), left: x, top: y });
  }
  return sharp(photo).rotate().resize(W, H, { fit: 'cover' })
    .composite(layers)
    .jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}

async function titleCard(recipe?: string): Promise<Buffer> {
  const logoH = recipe ? 250 : 330, gap = recipe ? 28 : 36;
  const lines = [
    { text: SITE_NAME, size: recipe ? 72 : 96 },
    ...(recipe ? [{ text: recipe, size: 88 }] : []),
  ];
  // Measure, then center the whole stack vertically
  const heights = lines.map((l) => textLine(l.text, l.size, 0).height);
  const total = logoH + heights.reduce((a, h) => a + gap + h, 0);
  let y = Math.round((H - total) / 2);
  const l = await logo(logoH);
  const logoTop = y;
  y += logoH;
  const paths = lines.map((line, i) => { y += gap; const t = textLine(line.text, line.size, y); y += heights[i]; return t.svg; });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g fill="${INK}">${paths.join('')}</g></svg>`;
  return sharp({ create: { width: W, height: H, channels: 3, background: PAPER } })
    .composite([
      { input: l.data, left: Math.round((W - l.info.width) / 2), top: logoTop },
      { input: Buffer.from(svg), left: 0, top: 0 },
    ])
    .jpeg({ quality: 85, mozjpeg: true }).toBuffer();
}

export function ogImage(photo?: string | Buffer, recipe?: string): Promise<Buffer> {
  return photo ? withPhoto(photo, recipe) : titleCard(recipe);
}

// The photo path as written in the recipe YAML (`image: ../../images/x.jpg`), resolved to a file
export async function recipePhoto(yamlPath: string): Promise<string | undefined> {
  const m = (await readFile(yamlPath, 'utf8')).match(/^image:\s*['"]?(.+?)['"]?\s*$/m);
  return m ? resolve(dirname(yamlPath), m[1]) : undefined;
}
