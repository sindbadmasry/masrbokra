/* =========================================================
   قراءة النصوص (OCR) عربي وإنجليزي على الجهاز نفسه: لا تُرسل أي صورة لأي خادم
   المحرك (حوالي 6 ميجا) يُحمَّل عند أول استخدام ثم يعمل بدون إنترنت
   ========================================================= */
import { fixLine } from './digits.js';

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
/** canvas → { text, confidence }. english: يقرأ الإنجليزية أيضاً */
export async function readText(canvas, { english = false, onProgress = () => {} } = {}) {
  report = (x) => onProgress(x.status === 'recognizing text' ? 'read' : 'load', x.progress || 0);
  const w = await engine(english ? 'ara+eng' : 'ara'), run = async (mode) => { await w.setParameters({ tessedit_pageseg_mode: mode, user_defined_dpi: '300', preserve_interword_spaces: '0' }); const { data } = await w.recognize(canvas, {}, { text: true, blocks: true }); return { text: pageText(data, gray), confidence: data.confidence || 0 }; };
  const px = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data, gray = { data: new Uint8Array(canvas.width * canvas.height), width: canvas.width, height: canvas.height }; for (let i = 0; i < gray.data.length; i++) gray.data[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
  let a = await run('4');
  // صفحة لم تُقرأ جيداً: تقسيم آخر للصفحة، ويفوز الأوضح
  if (a.confidence < 72 || a.text.length < 20) { const b = await run('3'), score = (r) => r.confidence * Math.min(1, r.text.length / 60); if (score(b) > score(a)) a = b; }
  return a;
}
export async function stopOcr() { if (worker) { const w = worker; worker = null; langs = ''; await w.terminate().catch(() => {}); } }
