import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as si from 'simple-icons';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const HALF = 630;
const FULL = 1280;
const MONO = 0.6;

// ───────────────────────── palette ─────────────────────────
const THEMES = {
  light: {
    name: 'light',
    bg: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', muted: '#7A5E5A', panel: '#F7ECE5', glint: '#F08A80',
    shades: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    portrait: ['#F1E2DD', '#F7C6BF', '#F3A79F', '#F08A80', '#E1141A', '#B70E14', '#9A0B10'],
  },
  dark: {
    name: 'dark',
    bg: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', muted: '#A98F8B', panel: '#1C0F10', glint: '#FF5A5E',
    shades: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    portrait: ['#24100F', '#5A0D12', '#7A1015', '#9A1218', '#C41419', '#E1141A', '#FF5A5E'],
  },
};

// ───────────────────────── helpers ─────────────────────────
const r2 = (n) => Math.round(n * 100) / 100;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const textW = (s, size) => s.length * size * MONO;

function cut(s, maxW, size) {
  const n = Math.floor(maxW / (size * MONO));
  return s.length <= n ? s : s.slice(0, Math.max(0, n - 1)) + '…';
}

function wrap(s, size, maxW, maxLines) {
  const n = Math.floor(maxW / (size * MONO));
  const lines = [];
  let cur = '';
  for (const w of s.split(/\s+/)) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= n) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = cut(lines.slice(maxLines - 1).join(' '), maxW, size);
  return kept;
}

const delays = (ms) =>
  ms == null ? '' : ` style="animation-delay:${(Array.isArray(ms) ? ms : [ms]).map((v) => v + 'ms').join(',')}"`;

function sq(x, y, w, fill, o = {}) {
  const h = o.h ?? w;
  return `<rect${o.cls ? ` class="${o.cls}"` : ''} x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="${o.rx ?? 2}"` +
    `${fill ? ` fill="${fill}"` : ''}${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw ?? 1}"` : ''}${delays(o.delay)}/>`;
}

function txt(x, y, s, o = {}) {
  const { size = 14, fill, weight, anchor, cls, delay, ls } = o;
  return `<text${cls ? ` class="${cls}"` : ''} x="${r2(x)}" y="${r2(y)}" font-size="${size}"${fill ? ` fill="${fill}"` : ''}` +
    `${weight ? ` font-weight="${weight}"` : ''}${anchor && anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}` +
    `${ls ? ` letter-spacing="${ls}"` : ''}${delays(delay)}>${esc(s)}</text>`;
}

function fnv(s) {
  let h = 0x811c9dc5;
  for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
const hash7 = (s) => fnv(s).toString(16).padStart(8, '0').slice(0, 7);

function rng(seed) {
  let x = fnv(seed) || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

// ───────────────────────── font ─────────────────────────
const fontBuf = await readFile(path.join(HERE, 'fonts', 'JetBrainsMono-Regular.ttf'));
const faceCache = new Map();
async function fontFace(text) {
  const chars = [...new Set(text + ' ')].sort().join('');
  if (!faceCache.has(chars)) {
    const woff = await subsetFont(fontBuf, chars, { targetFormat: 'woff2' });
    faceCache.set(chars, `@font-face{font-family:JBM;src:url(data:font/woff2;base64,${woff.toString('base64')}) format('woff2');font-style:normal;font-weight:400}`);
  }
  return faceCache.get(chars);
}

// ───────────────────────── motion ─────────────────────────
const KEYFRAMES =
  '@keyframes pop{0%{opacity:0;transform:scale(.2);animation-timing-function:cubic-bezier(.16,1,.3,1)}7%{opacity:1;transform:scale(1.12);animation-timing-function:cubic-bezier(.175,.885,.32,1.275)}13%{opacity:1;transform:scale(1)}88%{opacity:1;transform:scale(1);animation-timing-function:cubic-bezier(.4,0,1,1)}94%{opacity:0;transform:scale(.62)}100%{opacity:0;transform:scale(.2)}}' +
  '@keyframes drop{0%{opacity:0;transform:translateY(-26px);animation-timing-function:cubic-bezier(.16,1,.3,1)}8%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0);animation-timing-function:cubic-bezier(.4,0,1,1)}95%,100%{opacity:0;transform:translateY(-26px)}}' +
  '@keyframes flip{0%{opacity:0;transform:scaleX(.04);animation-timing-function:cubic-bezier(.16,1,.3,1)}7%{opacity:1;transform:scaleX(1)}88%{opacity:1;transform:scaleX(1);animation-timing-function:cubic-bezier(.4,0,1,1)}95%,100%{opacity:0;transform:scaleX(.04)}}' +
  '@keyframes fade{0%{opacity:0;animation-timing-function:cubic-bezier(.2,0,0,1)}8%{opacity:1}88%{opacity:1;animation-timing-function:cubic-bezier(.4,0,1,1)}94%,100%{opacity:0}}' +
  '@keyframes row{0%{opacity:0;transform:translateY(14px);animation-timing-function:cubic-bezier(.16,1,.3,1)}8%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0);animation-timing-function:cubic-bezier(.4,0,1,1)}95%,100%{opacity:0;transform:translateY(14px)}}';

const baseCss = () =>
  'text{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}' +
  '.pop,.drop,.flip,.fade,.row,.name{transform-box:fill-box;transform-origin:center}' +
  '@media (prefers-reduced-motion:reduce){.pop,.drop,.flip,.fade,.row,.glint,.name,.noise,.sweep,.bar,.note,.line{animation:none!important}}';

const animCss = (D) =>
  ['pop', 'drop', 'flip', 'fade', 'row'].map((n) => `.${n}{animation:${n} ${D}s linear infinite}`).join('') + KEYFRAMES;

// ───────────────────────── card shell ─────────────────────────
async function card({ name, w, h, theme, body, css = '', label }) {
  const face = await fontFace(unesc(body.replace(/<[^>]*>/g, '')));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">` +
    `<style>${face}${baseCss()}${css}</style>` +
    `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="18" fill="${theme.bg}" stroke="${theme.border}" stroke-width="1"/>` +
    `${body}</svg>`;
  return { name, w, h, theme: theme.name, svg, label };
}

const sampleBadge = (theme, x, y) => {
  const w = textW('Sample data', 10) + 18;
  return sq(x - w, y - 13, w, theme.panel, { rx: 6, h: 20, stroke: theme.border, sw: 1 }) +
    txt(x - w / 2, y + 1, 'Sample data', { size: 10, fill: theme.muted, anchor: 'middle' });
};

// ───────────────────────── icons ─────────────────────────
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const ICONS = {};
for (const [k, v] of Object.entries(si)) if (k.startsWith('si') && v?.path) ICONS[slug(v.title ?? k)] = v.path;
const LINE_ICONS = {
  website: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9s1.3-6.4 3.8-9z',
  mail: 'M3.5 6.5h17v11h-17V6.5zM3.5 6.8l8.5 6 8.5-6',
};

function icon(name, x, y, size, color) {
  const s = slug(name);
  const t = `translate(${r2(x)} ${r2(y)}) scale(${r2(size / 24)})`;
  if (LINE_ICONS[s]) return `<g transform="${t}"><path d="${LINE_ICONS[s]}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  if (ICONS[s]) return `<g transform="${t}"><path d="${ICONS[s]}" fill="${color}"/></g>`;
  return `<g transform="${t}"><rect x="3" y="3" width="18" height="18" rx="4.5" fill="none" stroke="${color}" stroke-width="1.8"/><rect x="9.5" y="9.5" width="5" height="5" rx="1" fill="${color}"/></g>`;
}

// ───────────────────────── 5x7 pixel font ─────────────────────────
const G = (s) => s.split('/');
const PIXEL = {
  A: G('.###./#...#/#...#/#####/#...#/#...#/#...#'), B: G('####./#...#/#...#/####./#...#/#...#/####.'),
  C: G('.####/#..../#..../#..../#..../#..../.####'), D: G('####./#...#/#...#/#...#/#...#/#...#/####.'),
  E: G('#####/#..../#..../####./#..../#..../#####'), F: G('#####/#..../#..../####./#..../#..../#....'),
  G: G('.####/#..../#..../#.###/#...#/#...#/.####'), H: G('#...#/#...#/#...#/#####/#...#/#...#/#...#'),
  I: G('.###./..#../..#../..#../..#../..#../.###.'), J: G('..###/...#./...#./...#./...#./#..#./.##..'),
  K: G('#...#/#..#./#.#../##.../#.#../#..#./#...#'), L: G('#..../#..../#..../#..../#..../#..../#####'),
  M: G('#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#'), N: G('#...#/##..#/#.#.#/#..##/#...#/#...#/#...#'),
  O: G('.###./#...#/#...#/#...#/#...#/#...#/.###.'), P: G('####./#...#/#...#/####./#..../#..../#....'),
  Q: G('.###./#...#/#...#/#...#/#.#.#/#..#./.##.#'), R: G('####./#...#/#...#/####./#.#../#..#./#...#'),
  S: G('.####/#..../#..../.###./....#/....#/####.'), T: G('#####/..#../..#../..#../..#../..#../..#..'),
  U: G('#...#/#...#/#...#/#...#/#...#/#...#/.###.'), V: G('#...#/#...#/#...#/#...#/#...#/.#.#./..#..'),
  W: G('#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#'), X: G('#...#/#...#/.#.#./..#../.#.#./#...#/#...#'),
  Y: G('#...#/#...#/.#.#./..#../..#../..#../..#..'), Z: G('#####/....#/...#./..#../.#.../#..../#####'),
  0: G('.###./#...#/#..##/#.#.#/##..#/#...#/.###.'), 1: G('..#../.##../..#../..#../..#../..#../.###.'),
  2: G('.###./#...#/....#/...#./..#../.#.../#####'), 3: G('####./....#/....#/.###./....#/....#/####.'),
  4: G('#...#/#...#/#...#/#####/....#/....#/....#'), 5: G('#####/#..../####./....#/....#/#...#/.###.'),
  6: G('.###./#..../#..../####./#...#/#...#/.###.'), 7: G('#####/....#/...#./..#../.#.../.#.../.#...'),
  8: G('.###./#...#/#...#/.###./#...#/#...#/.###.'), 9: G('.###./#...#/#...#/.####/....#/....#/.###.'),
  ' ': G('...../...../...../...../...../...../.....'), '.': G('...../...../...../...../...../.##../.##..'),
  '-': G('...../...../...../#####/...../...../.....'), ':': G('...../.##../.##../...../.##../.##../.....'),
  '/': G('....#/....#/...#./..#../.#.../#..../#....'), '!': G('..#../..#../..#../..#../..#../...../..#..'),
  '?': G('.###./#...#/....#/...#./..#../...../..#..'), '+': G('...../..#../..#../#####/..#../..#../.....'),
  '>': G('#..../.#.../..#../...#./..#../.#.../#....'), '<': G('....#/...#./..#../.#.../..#../...#./....#'),
};

// ───────────────────────── portrait ─────────────────────────
async function portraitLevels(file, cols = 40) {
  const meta = await sharp(file).metadata();
  const rows = Math.max(1, Math.round((cols * meta.height) / meta.width));
  const { data, info } = await sharp(file).resize(cols, rows, { fit: 'cover' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const lum = [];
  for (let i = 0; i < cols * rows; i++) {
    const o = i * info.channels;
    lum.push(0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]);
  }
  const sorted = [...lum].sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.01)];
  const hi = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
  const span = Math.max(1, hi - lo);
  const out = [];
  for (let r = 0; r < rows; r++) {
    out.push(lum.slice(r * cols, (r + 1) * cols).map((v) => Math.min(1, Math.max(0, (v - lo) / span))));
  }
  return out;
}

// ───────────────────────── 1. header ─────────────────────────
function headerCard(theme, cfg, levels) {
  const W = FULL, H = 420, D = 12;
  const prows = levels.length, pcols = levels[0].length;
  const cell = 7.8, pad = 1.4, px = 40, py = 15;
  let body = `<rect x="${px - 8}" y="${py - 8}" width="${r2(pcols * cell + 16)}" height="${r2(prows * cell + 16)}" rx="12" fill="${theme.panel}" stroke="${theme.border}" stroke-width="1.5"/>`;
  for (let x = 0; x < pcols; x++) {
    let g = `<g class="pop"${delays(x * 20)}>`;
    for (let y = 0; y < prows; y++) {
      const n = levels[y][x];
      const level = theme.name === 'dark' ? Math.round(Math.pow(n, 0.85) * 6) : Math.round((1 - n) * 6);
      g += sq(px + x * cell, py + y * cell, cell - pad, theme.portrait[level], { rx: 1.7 });
    }
    body += g + '</g>';
  }

  const name = String(cfg.name).slice(0, 8).toUpperCase();
  const ncols = name.length * 6 - 1;
  const ncell = Math.min(18, Math.floor((W - 440 - 40) / ncols));
  const nx = 440, ny = 100;
  const rand = rng('graph:' + cfg.username);
  const glyph = (ch) => PIXEL[ch] ?? PIXEL['?'];
  let noise = '', letters = '';
  for (let c = 0; c < ncols; c++) {
    let n = `<g class="noise" opacity="0"${delays(c * 14)}>`;
    for (let r = 0; r < 7; r++) n += sq(nx + c * ncell, ny + r * ncell, ncell - 2.2, theme.shades[Math.floor(rand() * 5)], { rx: 2.2 });
    noise += n + '</g>';
    const gc = c % 6;
    if (gc === 5) continue;
    const g = glyph(name[Math.floor(c / 6)]);
    let l = `<g class="name" fill="${theme.shades[4]}"${delays([700 + c * 26, 2500 + c * 26])}>`;
    for (let r = 0; r < 7; r++) if (g[r][gc] === '#') l += sq(nx + c * ncell, ny + r * ncell, ncell - 2.2, null, { rx: 2.2 });
    letters += l + '</g>';
  }
  body += noise + letters;
  body += txt(440, 288, cut(cfg.role, 780, 22), { size: 22, fill: theme.text, cls: 'fade', delay: 1500 });
  body += txt(440, 322, cfg.location, { size: 17, fill: theme.muted, cls: 'fade', delay: 1650 });

  const css = animCss(D) +
    `.noise{animation:noise ${D}s linear infinite}.name{animation:pop ${D}s linear infinite,glint ${D}s linear infinite}` +
    '@keyframes noise{0%{opacity:0}4%{opacity:.95}24%{opacity:.95}32%,100%{opacity:0}}' +
    `@keyframes glint{0%,24%{fill:${theme.shades[4]}}29%{fill:${theme.glint}}34%,100%{fill:${theme.shades[4]}}}`;
  return card({ name: 'header', w: W, h: H, theme, body, css, label: `${cfg.name} — ${cfg.role}, ${cfg.location}` });
}

// ───────────────────────── 2. about ─────────────────────────
function aboutCard(theme, cfg) {
  const W = FULL, D = 11;
  const rows = cfg.about.slice(0, 5);
  const top = 100, step = 56, lineX = 52;
  const H = Math.max(240, top + (rows.length - 1) * step + 64);
  let body = txt(40, 52, 'git log --graph --oneline', { size: 15, fill: theme.muted });
  body += `<line x1="40" y1="70" x2="${W - 40}" y2="70" stroke="${theme.border}" stroke-width="1"/>`;
  const firstY = top - 6, lastY = top + (rows.length - 1) * step - 6, len = lastY - firstY;
  if (len > 0) body += `<line class="line" x1="${lineX}" y1="${firstY}" x2="${lineX}" y2="${lastY}" stroke="${theme.shades[1]}" stroke-width="2" stroke-linecap="round"/>`;
  rows.forEach((r, i) => {
    const y = top + i * step;
    let g = `<g class="row"${delays(320 + i * 140)}>`;
    g += sq(lineX - 4.5, y - 6 - 4.5, 9, theme.shades[4], { rx: 2 });
    g += txt(76, y, hash7(r.message), { size: 15, fill: theme.shades[4] });
    if (i === 0) g += txt(160, y, '(HEAD -> main)', { size: 14, fill: theme.muted });
    g += txt(310, y, cut(r.message, 780, 17), { size: 17, fill: theme.text });
    g += txt(W - 40, y, r.date, { size: 14, fill: theme.muted, anchor: 'end' });
    body += g + '</g>';
  });
  const css = animCss(D) +
    `.line{stroke-dasharray:${len};stroke-dashoffset:0;animation:draw ${D}s linear infinite}` +
    `@keyframes draw{0%{stroke-dashoffset:${len};animation-timing-function:cubic-bezier(.16,1,.3,1)}14%{stroke-dashoffset:0}88%{stroke-dashoffset:0;animation-timing-function:cubic-bezier(.4,0,1,1)}94%,100%{stroke-dashoffset:${len}}}`;
  return card({ name: 'about', w: W, h: H, theme, body, css, label: 'About — recent work as a git log graph' });
}

// ───────────────────────── 3. stack ─────────────────────────
function stackCard(theme, cfg) {
  const W = FULL, D = 12, pad = 36, gap = 12, cols = 8, tileH = 112;
  const tileW = (W - pad * 2 - gap * (cols - 1)) / cols;
  const items = cfg.stack.slice(0, 16);
  const rows = Math.ceil(items.length / cols);
  const H = pad * 2 + rows * tileH + (rows - 1) * gap;
  let body = '';
  items.forEach((item, i) => {
    const x = pad + (i % cols) * (tileW + gap), y = pad + Math.floor(i / cols) * (tileH + gap);
    body += `<g class="flip"${delays(120 + i * 70)}>` +
      sq(x, y, tileW, theme.panel, { rx: 14, h: tileH, stroke: theme.border, sw: 1 }) +
      icon(item, x + (tileW - 26) / 2, y + 24, 26, theme.text) +
      txt(x + tileW / 2, y + 86, cut(item, tileW - 16, 13), { size: 13, fill: theme.muted, anchor: 'middle' }) + '</g>';
  });
  return card({ name: 'stack', w: W, h: H, theme, body, css: animCss(D), label: `Stack — ${items.length} tools` });
}

// ───────────────────────── 4. stats ─────────────────────────
function statsCard(theme, data) {
  const W = HALF, H = 320, D = 11;
  const items = [['commits', data.commits], ['PRs', data.pullRequests], ['issues', data.issues], ['stars', data.stars], ['repos', data.repoCount]];
  const max = Math.max(...items.map((i) => i[1]));
  const blocks = (v) => (max <= 0 ? 1 : Math.max(1, Math.round((Math.log10(v + 1) / Math.log10(max + 1)) * 9)));
  const colW = (W - 56) / 5, blockH = 13, pitch = 17, bottom = 268;
  let body = txt(28, 40, 'GitHub stats · last 12 months', { size: 13, fill: theme.muted });
  if (data.sample) body += sampleBadge(theme, W - 28, 40);
  items.forEach(([label, v], i) => {
    const cx = 28 + i * colW + colW / 2, n = blocks(v);
    for (let b = 0; b < n; b++) body += sq(cx - 23, bottom - (b + 1) * pitch, 46, theme.shades[4], { rx: 3, h: blockH, cls: 'drop', delay: 200 + i * 80 + b * 45 });
    const d = 200 + i * 80 + n * 45 + 120;
    body += txt(cx, bottom - n * pitch - 12, String(v), { size: 24, fill: theme.text, weight: 700, anchor: 'middle', cls: 'fade', delay: d });
    body += txt(cx, bottom + 26, label, { size: 12, fill: theme.muted, anchor: 'middle', cls: 'fade', delay: d });
  });
  return card({ name: 'stats', w: W, h: H, theme, body, css: animCss(D), label: `Stats — ${items.map(([l, v]) => `${v} ${l}`).join(', ')}` });
}

// ───────────────────────── 5. languages ─────────────────────────
function languagesCard(theme, data) {
  const W = HALF, H = 320, D = 11, pad = 28;
  const total = data.languages.reduce((n, l) => n + l.size, 0) || 1;
  const ranked = data.languages.map((l) => ({ name: l.name, pct: (l.size / total) * 100 }));
  const rest = ranked.slice(4).reduce((n, l) => n + l.pct, 0);
  const legend = ranked.slice(0, 4);
  if (rest > 0.5) legend.push({ name: 'other', pct: rest, other: true });
  const shadeOf = (i) => (legend[i].other ? theme.muted : theme.shades[4 - i]);
  let cum = 0;
  const bounds = legend.map((l) => (cum += l.pct, Math.round(cum)));
  let body = txt(pad, 38, 'Languages · by code size', { size: 13, fill: theme.muted });
  if (data.sample) body += sampleBadge(theme, W - pad, 38);
  for (let i = 0; i < 100; i++) {
    const j = bounds.findIndex((b) => b > i);
    const fill = j === -1 ? theme.shades[0] : shadeOf(j);
    body += sq(pad + (i % 10) * 24, 64 + Math.floor(i / 10) * 24, 19.5, fill, { rx: 3, cls: 'pop', delay: 260 + i * 12 });
  }
  legend.forEach((l, i) => {
    const y = 80 + i * 27;
    body += sq(pad + 272, y - 11, 12, shadeOf(i), { rx: 2.5 });
    body += txt(pad + 292, y, cut(l.name, 190, 13), { size: 13, fill: theme.text });
    body += txt(W - pad, y, `${l.pct.toFixed(1)}%`, { size: 12, fill: theme.muted, anchor: 'end' });
  });
  return card({ name: 'languages', w: W, h: H, theme, body, css: animCss(D), label: `Languages — ${legend.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(', ')}` });
}

// ───────────────────────── 6. streak ─────────────────────────
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function streakCard(theme, data) {
  const W = FULL, H = 300, D = 14;
  const weeks = data.calendar.weeks;
  const max = Math.max(1, ...weeks.flat().map((d) => d.count));
  const level = (c) => (c === 0 ? 0 : Math.min(4, 1 + Math.floor((c / max) * 3.999)));
  const x0 = 64, y0 = 96, pitch = 16, size = 13.5;
  const { current, longest } = data.streaks;
  const dayRow = (date) => new Date(date + 'T00:00:00Z').getUTCDay();
  let body = txt(44, 40, 'Contributions · last 12 months', { size: 13, fill: theme.muted });
  if (data.sample) body += sampleBadge(theme, W - 44, 40);

  let glowIdx = 0, prevMonth = -1, lastLabelW = -9;
  weeks.forEach((wk, w) => {
    const m = new Date(wk[0].date + 'T00:00:00Z').getUTCMonth();
    if (m !== prevMonth) {
      if (w - lastLabelW >= 3) { body += txt(x0 + w * pitch, 84, MONTHS[m], { size: 10.5, fill: theme.muted }); lastLabelW = w; }
      prevMonth = m;
    }
    let g = `<g class="pop"${delays(w * 18)}>`;
    for (const d of wk) {
      const lv = level(d.count);
      const inLongest = longest.start && d.date >= longest.start && d.date <= longest.end;
      g += sq(x0 + w * pitch, y0 + dayRow(d.date) * pitch, size,
        theme.shades[inLongest ? Math.max(lv, 2) : lv], inLongest ? { rx: 2.5, cls: 'glint', delay: 1800 + glowIdx++ * 40 } : { rx: 2.5 });
    }
    body += g + '</g>';
  });
  ['Mon', 'Wed', 'Fri'].forEach((l, i) => {
    body += txt(x0 - 10, y0 + (1 + i * 2) * pitch + size / 2 - 2, l, { size: 10.5, fill: theme.muted, anchor: 'end' });
  });
  let legend = txt(x0, 236, 'less', { size: 10.5, fill: theme.muted });
  for (let i = 0; i < 5; i++) legend += sq(x0 + 34 + i * pitch, 236 - 11, size, theme.shades[i], { rx: 2.5 });
  legend += txt(x0 + 34 + 5 * pitch + 8, 236, 'more', { size: 10.5, fill: theme.muted });
  body += `<g class="fade"${delays(1100)}>${legend}</g>`;

  const dayWord = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
  const range = (s, none) => (s.start ? `${s.start} → ${s.end}` : none);
  [
    ['TOTAL CONTRIBUTIONS', String(data.totalContributions), 'in the last year'],
    ['CURRENT STREAK', dayWord(current.days), range(current, 'no active streak')],
    ['LONGEST STREAK', dayWord(longest.days), range(longest, 'no streak yet')],
  ].forEach(([label, value, sub], i) => {
    const y = 84 + i * 72, d = 900 + i * 180;
    body += txt(980, y, label, { size: 10.5, fill: theme.muted, ls: 0.6, cls: 'fade', delay: d });
    body += txt(980, y + 27, value, { size: 27, fill: theme.shades[4], weight: 700, cls: 'fade', delay: d + 60 });
    body += txt(980, y + 46, sub, { size: 10.5, fill: theme.muted, cls: 'fade', delay: d + 120 });
  });

  const css = animCss(D) + `.glint{animation:glow ${D}s linear infinite}` +
    `@keyframes glow{0%,20%{stroke:transparent;stroke-width:0;animation-timing-function:cubic-bezier(.2,0,0,1)}27%{stroke:${theme.shades[4]};stroke-width:2.4}35%,100%{stroke:transparent;stroke-width:0}}`;
  return card({ name: 'streak', w: W, h: H, theme, body, css, label: `Contributions — ${data.totalContributions} total, current streak ${current.days} days, longest ${longest.days} days` });
}

// ───────────────────────── 7. projects ─────────────────────────
function projectsHeading(theme, cfg) {
  const W = FULL, H = 120, D = 10;
  const body = txt(40, 74, 'Projects', { size: 26, fill: theme.text, weight: 700, cls: 'fade' }) +
    txt(W - 40, 72, `${cfg.projects.length} repositories`, { size: 13, fill: theme.muted, anchor: 'end', cls: 'fade', delay: 200 });
  return card({ name: 'projects', w: W, h: H, theme, body, css: animCss(D), label: `Projects — ${cfg.projects.length} repositories` });
}

function projectCard(theme, p, index) {
  const W = HALF, H = 200, D = 10, pad = 28;
  let body = txt(pad, 48, cut(p.name, 574, 19), { size: 19, fill: theme.shades[4], weight: 700, cls: 'fade', delay: 60 });
  wrap(p.description, 13.5, W - 56, 2).forEach((l, i) => {
    body += txt(pad, 80 + i * 21, l, { size: 13.5, fill: theme.muted, cls: 'fade', delay: 140 + i * 60 });
  });
  body += `<g class="fade"${delays(320)}>${sq(pad, 130, 9, theme.shades[4], { rx: 2 })}${txt(44, 138, p.language, { size: 12.5, fill: theme.muted })}</g>`;
  let x = pad;
  p.tags.slice(0, 3).forEach((tag, i) => {
    const label = cut(tag, 120, 10.5), w = textW(label, 10.5) + 18;
    body += `<g class="fade"${delays(380 + i * 60)}>${sq(x, 156, w, theme.panel, { rx: 6, h: 22, stroke: theme.border, sw: 1 })}${txt(x + w / 2, 171, label, { size: 10.5, fill: theme.muted, anchor: 'middle' })}</g>`;
    x += w + 8;
  });
  return card({ name: `project-${index + 1}`, w: W, h: H, theme, body, css: animCss(D), label: `${p.name} — ${p.description}` });
}

// ───────────────────────── 8. links ─────────────────────────
const LINK_META = {
  github: { label: 'GitHub', icon: 'github' },
  youtube: { label: 'YouTube', icon: 'youtube' },
  website: { label: 'Website', icon: 'website' },
  email: { label: 'Email', icon: 'mail' },
};
function linkCard(theme, key, url) {
  const W = 300, H = 130, D = 10;
  const meta = LINK_META[key] ?? { label: key, icon: key };
  const body = `<g class="pop">${sq(16, 16, 268, theme.panel, { rx: 14, h: 98, stroke: theme.border, sw: 1 })}` +
    icon(meta.icon, W / 2 - 16, 32, 32, theme.text) + txt(W / 2, 96, meta.label, { size: 14, fill: theme.text, anchor: 'middle' }) + '</g>';
  return card({ name: `link-${key}`, w: W, h: H, theme, body, css: animCss(D), label: `${meta.label} — ${url}` });
}

// ───────────────────────── 9. footer ─────────────────────────
function footerCard(theme) {
  const W = FULL, H = 150, D = 12;
  let body = txt(45, 58, '$ git push origin main', { size: 19, fill: theme.text, cls: 'fade' }) +
    txt(W - 45, 58, 'Everything up-to-date', { size: 15, fill: theme.shades[4], anchor: 'end', cls: 'note', delay: 0 });
  const n = 46, s = 20, gap = 6, x0 = (W - (n * (s + gap) - gap)) / 2;
  for (let i = 0; i < n; i++) body += sq(x0 + i * (s + gap), 86, s, theme.shades[4], { rx: 3, cls: 'bar', delay: 200 + i * 18 });
  const css = animCss(D) + `.bar{animation:bar ${D}s linear infinite}.note{animation:note ${D}s linear infinite}` +
    `@keyframes bar{0%{fill:${theme.shades[0]}}22%{fill:${theme.shades[4]}}88%{fill:${theme.shades[4]}}94%,100%{fill:${theme.shades[0]}}}` +
    '@keyframes note{0%,30%{opacity:0;animation-timing-function:cubic-bezier(.16,1,.3,1)}36%{opacity:1}88%{opacity:1;animation-timing-function:cubic-bezier(.4,0,1,1)}94%,100%{opacity:0}}';
  return card({ name: 'footer', w: W, h: H, theme, body, css, label: 'Footer — git push origin main, everything up-to-date' });
}

// ───────────────────────── data ─────────────────────────
function sampleData(cfg) {
  const rand = rng('sample:' + cfg.username);
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  const days = [];
  for (let i = 370; i >= 0; i--) {
    const d = new Date(end.getTime() - i * 864e5);
    const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
    const count = weekend ? (rand() < 0.62 ? 0 : 1 + Math.floor(rand() * 3)) : (rand() < 0.3 ? 0 : 1 + Math.floor(rand() * 7));
    days.push({ date: d.toISOString().slice(0, 10), count });
  }
  const L = days.length;
  const start = L - 47;
  days[start - 1].count = 0;
  for (let i = 0; i < 27; i++) days[start + i].count = Math.max(1, days[start + i].count);
  days[start + 27].count = 0;
  days[L - 7].count = 0;
  for (let i = L - 6; i < L; i++) days[i].count = Math.max(1, days[i].count);
  const weeks = [];
  for (const d of days) {
    if (!weeks.length || new Date(d.date + 'T00:00:00Z').getUTCDay() === 0) weeks.push([]);
    weeks[weeks.length - 1].push(d);
  }
  return {
    sample: true, login: cfg.username, followers: 4, repoCount: 10, stars: 17, commits: 486, pullRequests: 38, issues: 21, totalContributions: 612,
    languages: [['TypeScript', 412000], ['CSS', 96000], ['JavaScript', 74000], ['HTML', 38000], ['Python', 12000], ['Shell', 4000]].map(([name, size]) => ({ name, size })),
    repos: [], calendar: { weeks },
    streaks: {
      current: { days: 6, start: days[L - 6].date, end: days[L - 1].date },
      longest: { days: 27, start: days[start].date, end: days[start + 26].date },
    },
  };
}

async function loadData(cfg) {
  try {
    const file = path.join(HERE, 'data', 'github.json');
    await access(file);
    const data = JSON.parse(await readFile(file, 'utf8'));
    if (!data.calendar?.weeks?.length) throw new Error('calendar missing');
    for (const p of cfg.projects) {
      const hit = data.repos.find((r) => r.name.toLowerCase() === p.name.toLowerCase());
      if (hit?.language) p.language = hit.language;
    }
    return { ...data, sample: false };
  } catch {
    console.log('No usable profile/data/github.json — using sample data.');
    return sampleData(cfg);
  }
}

// ───────────────────────── README / preview ─────────────────────────
const picture = (name, alt, width, scheme) =>
  scheme
    ? `<img src="profile/cards/${name}-${scheme}.svg" alt="${esc(alt)}" width="${width}">`
    : `<picture>\n  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg">\n  <img src="profile/cards/${name}-dark.svg" alt="${esc(alt)}" width="${width}">\n</picture>`;

function readmeBody(cfg, labels, scheme) {
  const pic = (name, width) => picture(name, labels.get(name), width, scheme);
  const row = (...items) => `<p align="center">\n${items.join('\n')}\n</p>`;
  const link = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
  const blocks = [row(pic('header', '100%')), row(pic('about', '100%')), row(pic('stack', '100%')),
    row(pic('stats', '49%'), pic('languages', '49%')), row(pic('streak', '100%')), row(pic('projects', '100%'))];
  for (let i = 0; i < cfg.projects.length; i += 2) {
    blocks.push(row(...cfg.projects.slice(i, i + 2).map((p, j) => link(p.url, pic(`project-${i + j + 1}`, '49%')))));
  }
  blocks.push(row(...Object.entries(cfg.links).slice(0, 4).map(([k, url]) => link(url, pic(`link-${k}`, '23%')))));
  blocks.push(row(pic('footer', '100%')));
  return blocks.join('\n\n') + '\n';
}

const previewPage = (cfg, labels) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>Profile cards — light and dark</title>` +
  `<style>body{margin:0;font-family:system-ui;background:#888}.panel{width:1012px;margin:24px auto;padding:16px;box-sizing:border-box}` +
  `.dark{background:#0d1117}.light{background:#fff}img{vertical-align:middle;max-width:100%}p{margin:0 0 8px}</style></head><body>` +
  `<div class="panel dark">${readmeBody(cfg, labels, 'dark')}</div><div class="panel light">${readmeBody(cfg, labels, 'light')}</div></body></html>\n`;

// ───────────────────────── main ─────────────────────────
async function main() {
  const cfg = JSON.parse(await readFile(path.join(HERE, 'config.json'), 'utf8'));
  const data = await loadData(cfg);
  const levels = await portraitLevels(path.join(ROOT, cfg.photo), 40);
  const builders = [
    (t) => headerCard(t, cfg, levels), (t) => aboutCard(t, cfg), (t) => stackCard(t, cfg),
    (t) => statsCard(t, data), (t) => languagesCard(t, data), (t) => streakCard(t, data), (t) => projectsHeading(t, cfg),
    ...cfg.projects.map((p, i) => (t) => projectCard(t, p, i)),
    ...Object.entries(cfg.links).slice(0, 4).map(([k, url]) => (t) => linkCard(t, k, url)),
    (t) => footerCard(t),
  ];
  const out = path.join(HERE, 'cards');
  await mkdir(out, { recursive: true });
  const pngDir = process.env.PREVIEW_PNG;
  if (pngDir) await mkdir(pngDir, { recursive: true });
  const labels = new Map();
  let count = 0, bytes = 0;
  for (const build of builders) {
    for (const theme of [THEMES.light, THEMES.dark]) {
      const c = await build(theme);
      const file = `${c.name}-${theme.name}.svg`;
      await writeFile(path.join(out, file), c.svg);
      const img = sharp(Buffer.from(c.svg));
      const meta = await img.metadata();
      if (meta.width !== c.w || meta.height !== c.h) throw new Error(`${file} is ${meta.width}x${meta.height}, expected ${c.w}x${c.h}`);
      if (pngDir) await img.png().toFile(path.join(pngDir, `${c.name}-${theme.name}.png`));
      labels.set(c.name, c.label);
      count++;
      bytes += Buffer.byteLength(c.svg);
    }
  }
  await writeFile(path.join(ROOT, 'README.md'), readmeBody(cfg, labels));
  await writeFile(path.join(ROOT, 'preview.html'), previewPage(cfg, labels));
  console.log(`Rendered ${count} SVGs → profile/cards/ (${Math.round(bytes / 1024)} KB)`);
  console.log(`Wrote README.md and preview.html${data.sample ? ' (sample data)' : ''}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
