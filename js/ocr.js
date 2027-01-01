/* =========================================================
   قراءة النصوص (OCR) عربي وإنجليزي على الجهاز نفسه: لا تُرسل أي صورة لأي خادم
   المحرك (حوالي 6 ميجا) يُحمَّل عند أول استخدام ثم يعمل بدون إنترنت
   ========================================================= */
import { fixLine, arabicDigits } from './digits.js';
import { splitPage, isSideways } from './ocrlayout.js';

const DIR = new URL('./vendor/ocr/', import.meta.url).href;
const SIMD = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
let worker = null, langs = '', report = () => {};

async function engine(lang) {
  if (worker && langs === lang) return worker;
  if (worker) { const w = worker; worker = null; await w.terminate(); }
  const m = await import('./vendor/ocr/tesseract.js'), create = (m.default && m.default.createWorker) || m.createWorker;
  worker = await create(lang.split('+'), 1, { workerPath: `${DIR}worker.js`, corePath: `${DIR}${WebAssembly.validate(SIMD) ? 'core-simd' : 'core'}.js`, langPath: DIR.replace(/\/$/, ''), workerBlobURL: false, gzip: true, cacheMethod: 'none', logger: (x) => report(x), errorHandler: () => {} });
  langs = lang; return worker;
}
/** تنظيف الناتج: رموز الاتجاه، التطويل، والمسافات، والأسطر التي كلها رموز من خطوط الجداول */
export function cleanText(t) {
  return String(t || '').normalize('NFC').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/([\u0621-\u064a])\u0640+(?=[\u0621-\u064a])/g, '$1')
    .split('\n').filter(l => !l.trim() || /[\p{L}\p{N}]/u.test(l)).map(l => l.replace(/[|¦]+/g, ' ').replace(/[ \t]{2,}/g, '  ').replace(/\s+([،؛:.!؟])/g, '$1').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** نص الصفحة من نتيجة المحرك بعد تصحيح الأرقام العربية */
export function pageText(data, gray) {
  if (!data.blocks || !data.blocks.length) return cleanText(data.text);
  return cleanText(data.blocks.map(b => b.paragraphs.map(p => p.lines.map(l => fixLine(gray, l) ?? l.text.trim()).join('\n')).join('\n')).join('\n\n'));
}
/** كلمات المحرك موزعة على سطور خانة معروفة المكان: [{ bbox, words }] */
export function rowsOf(data, gray, rows) {
  const at = rows.map(() => []), lines = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
  for (const l of lines) for (const w of l.words) { const y = (w.bbox.y0 + w.bbox.y1) / 2; let k = 0; rows.forEach((r, i) => { if (Math.abs((r[0] + r[1]) / 2 - y) < Math.abs((rows[k][0] + rows[k][1]) / 2 - y)) k = i; }); at[k].push([l, w]); }
  return rows.map((r, i) => {
    const all = at[i], parts = [...new Set(all.map(([l]) => l))]; if (parts.length > 1) { const x = (l) => Math.max(...all.filter(([m]) => m === l).map(([, w]) => w.bbox.x1)); parts.sort((a, b) => x(b) - x(a)); }
    return { gray, bbox: { x0: 0, x1: gray.width, y0: Math.floor(r[0]), y1: Math.ceil(r[1]) }, words: parts.flatMap(l => all.filter(([m]) => m === l).map(([, w]) => w)) };
  });
}
/** نص السطور بعد تصحيح الأرقام. السطر غير المفهوم (ختم أو بقعة) يُترك */
export function rowsText(lines, sizes, arabic) {
  return cleanText(lines.map(l => fixLine(l.gray, l, sizes, arabic) ?? (l.words.reduce((s, w) => s + (w.confidence - 38) * w.text.length, 0) < 0 ? '' : l.words.map(w => w.text).join(' '))).filter(Boolean).join('\n'));
}
const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const grayOf = (c) => { const px = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, g = { data: new Uint8Array(c.width * c.height), width: c.width, height: c.height }; for (let i = 0; i < g.data.length; i++) g.data[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8; return g; };
const turn = (c, n) => { if (!n) return c; const o = n % 2 ? canvasOf(c.height, c.width) : canvasOf(c.width, c.height), g = o.getContext('2d'); g.translate(o.width / 2, o.height / 2); g.rotate(n * Math.PI / 2); g.drawImage(c, -c.width / 2, -c.height / 2); return o; };
const shrink = (c, max) => { const k = max / Math.max(c.width, c.height); if (k >= 1) return c; const o = canvasOf(c.width * k, c.height * k), g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height); return o; };
/** الخانة بحروف بالحجم الذي يقرؤه المحرك جيداً */
function cellCanvas(z) {
  const c = canvasOf(z.width, z.height), im = new ImageData(z.width, z.height); for (let i = 0; i < z.data.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = z.data[i]; im.data[i * 4 + 3] = 255; } c.getContext('2d').putImageData(im, 0, 0);
  const k = Math.max(0.5, Math.min(2.5, 34 / z.letter, 3000 / z.width)), m = 20, o = canvasOf(z.width * k + m * 2, z.height * k + m * 2), g = o.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height); g.imageSmoothingQuality = 'high'; g.drawImage(c, m, m, z.width * k, z.height * k); return { canvas: o, sizes: [0.75, 1.3].map(q => { const t = canvasOf(o.width * q, o.height * q), x = t.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(o, 0, 0, t.width, t.height); return { gray: grayOf(t), k: q }; }), rows: z.rows.map(r => r.map(y => y * k + m)) };
}
/** صف الجدول الذي خاناته سطر واحد يُكتب في سطر، والخانات الطويلة كل خانة وحدها. «؟» خانة لم تُقرأ: تحفظ ترتيب الأعمدة */
export function joinRows(list) {
  const rows = []; for (const c of list) { const r = rows[rows.length - 1]; if (r && c.row !== undefined && r[0].row === c.row) r.push(c); else rows.push([c]); }
  let text = '', was = false; for (const all of rows) { const open = all.some(c => c.text.includes('\n')), r = open || all.every(c => c.text === '؟') ? all.filter(c => c.text !== '؟') : all; if (!r.length) continue; const flat = r.length > 1 && r.every(c => !c.text.includes('\n')); text += (text ? (flat && was ? '\n' : '\n\n') : '') + r.map(c => c.text).join(flat ? ' | ' : '\n\n'); was = flat; } return text;
}
/** canvas → { text, confidence, turns }. english: يقرأ الإنجليزية أيضاً. turns: أرباع اللفات التي احتاجتها الصفحة */
export async function readText(canvas, { english = false, onProgress = () => {} } = {}) {
  let from = 0, span = 1, last = 0; const step = (x) => { last = Math.max(last, Math.min(1, from + span * x)); onProgress('read', last); };
  report = (x) => x.status === 'recognizing text' ? step(x.progress || 0) : last || onProgress('load', x.progress || 0);
  const w = await engine(english ? 'ara+eng' : 'ara'), run = async (c, mode, gray = grayOf(c)) => { await w.setParameters({ tessedit_pageseg_mode: mode, user_defined_dpi: '300', preserve_interword_spaces: '0' }); const { data } = await w.recognize(c, {}, { text: true, blocks: true }); return { data, gray, text: pageText(data, gray), confidence: data.confidence || 0 }; };
  // ورقة مصورة بالجنب: تُجرَّب اللفتان على جزء فيه كتابة ويفوز الأوضح
  let turns = 0; const first = grayOf(canvas);
  if (isSideways(first)) { span = 0.06; const s = []; for (const n of [1, 3]) { const c = turn(canvas, n), k = 0.5, o = canvasOf(c.width * k, c.height * k); o.getContext('2d').drawImage(c, c.width * (1 - k) / 2, c.height * (1 - k) / 2, o.width, o.height, 0, 0, o.width, o.height); s.push([n, (await run(o, '4')).confidence]); from += span; } turns = s[0][1] >= s[1][1] ? 1 : 3; canvas = turn(canvas, turns); }
  const gray = turns ? grayOf(canvas) : first, cells = splitPage(gray), start = from;
  if (cells) {
    const size = cells.reduce((n, z) => n + z.width * z.height, 0), read = [], out = []; let sum = 0, weight = 0;
    for (const z of cells) { span = (1 - start) * z.width * z.height / size; const p = cellCanvas(z), r = await run(p.canvas, '6'); from += span; step(0); read.push({ z, sizes: p.sizes, lines: rowsOf(r.data, r.gray, p.rows), confidence: r.confidence }); }
    const arabic = arabicDigits(read.flatMap(r => r.lines));
    for (const r of read) { const text = rowsText(r.lines, r.sizes, arabic); if (!text) { if (r.z.cell && r.lines.length === 1) out.push({ text: '؟', row: r.z.row }); continue; } out.push({ text, row: r.z.row }); sum += r.confidence * text.length; weight += text.length; }
    if (weight > 20) return { text: joinRows(out), confidence: sum / weight, turns };
  }
  canvas = shrink(canvas, 2000); const plain = grayOf(canvas); from = start; span = 1 - start;
  let a = await run(canvas, '4', plain);
  // صفحة لم تُقرأ جيداً: تقسيم آخر للصفحة، ويفوز الأوضح
  if (a.confidence < 72 || a.text.length < 20) { const b = await run(canvas, '3', plain), score = (r) => r.confidence * Math.min(1, r.text.length / 60); if (score(b) > score(a)) a = b; }
  return { text: a.text, confidence: a.confidence, turns };
}
export async function stopOcr() { if (worker) { const w = worker; worker = null; langs = ''; await w.terminate().catch(() => {}); } }
