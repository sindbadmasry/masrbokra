/* =========================================================
   دمج الصور وملفات PDF في ملف واحد، وتحويل ورقة Excel إلى PDF
   مكتبة pdf-lib محلية وتُحمَّل عند أول استخدام فقط
   ========================================================= */
let lib = null;
const load = () => lib || (lib = import('./vendor/pdf-lib.js'));
export const toBase64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8190) s += String.fromCharCode(...b.subarray(i, i + 8190)); return btoa(s); };
export const fromBase64 = (t) => Uint8Array.from(atob(t), c => c.charCodeAt(0));
const A4 = [595.28, 841.89];

export async function pdfPages(bytes) {
  const { PDFDocument } = await load();
  try { return (await PDFDocument.load(bytes)).getPageCount(); } catch (e) { throw new Error(/encrypt/i.test(e.message) ? 'ملف PDF محمي بكلمة سر ولا يمكن دمجه' : 'ملف PDF تالف أو غير مدعوم'); }
}
/** parts: [{ mime, bytes, w?, h? }] بالترتيب → بايتات PDF */
export async function mergePdf(parts, title = '') {
  const { PDFDocument } = await load(), out = await PDFDocument.create();
  for (const p of parts) {
    if (p.mime === 'application/pdf') { const src = await PDFDocument.load(p.bytes); (await out.copyPages(src, src.getPageIndices())).forEach(x => out.addPage(x)); continue; }
    const img = p.mime === 'image/png' ? await out.embedPng(Uint8Array.from(p.bytes)) : await out.embedJpg(Uint8Array.from(p.bytes)), wide = img.width > img.height, r = Math.max(img.width, img.height) / Math.min(img.width, img.height);
    // نسبة قريبة من A4 تملأ الصفحة، وغيرها صفحة بمقاسها
    const W = wide ? A4[1] : A4[0], H = Math.abs(r - Math.SQRT2) < 0.13 ? (wide ? A4[0] : A4[1]) : W * img.height / img.width;
    out.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H });
  }
  out.setTitle(title, { showInWindowTitleBar: true }); out.setProducer('Masr Bokra'); out.setCreator('Masr Bokra');
  return out.save();
}
/**
 * فك PDF إلى صفحات: الصفحة المصوّرة (سكانر أو CamScanner) تعود صورة قابلة للتعديل، وغيرها يبقى صفحة PDF كما هي
 * → [{ mime, bytes }]
 */
export async function splitPdf(bytes) {
  const { PDFDocument, PDFName, PDFRawStream, PDFDict, PDFArray } = await load(), src = await PDFDocument.load(bytes), N = (x) => PDFName.of(x), out = [];
  for (const [i, page] of src.getPages().entries()) {
    const res = page.node.Resources(), xo = res && res.lookup(N('XObject')), images = [];
    if (xo instanceof PDFDict && !(res.lookup(N('Font')) instanceof PDFDict && res.lookup(N('Font')).keys().length)) xo.keys().forEach(k => images.push(xo.lookup(k)));
    const x = images.length === 1 && images[0] instanceof PDFRawStream ? images[0] : null, f = x && x.dict.lookup(N('Filter')), name = f instanceof PDFArray ? (f.size() === 1 ? f.lookup(0) : null) : f, cs = x && x.dict.lookup(N('ColorSpace'));
    if (x && name === N('DCTDecode') && cs !== N('DeviceCMYK') && !page.getRotation().angle) { out.push({ mime: 'image/jpeg', bytes: x.contents }); continue; }
    const one = await PDFDocument.create(); (await one.copyPages(src, [i])).forEach(p => one.addPage(p)); out.push({ mime: 'application/pdf', bytes: await one.save() });
  }
  return out;
}
let pdfjs = null;
/** رسم صفحات PDF (أي نوع: مكتوب أو مصوَّر) صوراً، لتعديلها أو ضغطها أو قراءة نصها */
export async function renderPdf(bytes, { maxSide = 2400, onPage = () => {} } = {}) {
  pdfjs = pdfjs || import('./vendor/pdfjs/pdf.js'); const lib = await pdfjs; lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/worker.js', import.meta.url).href;
  let doc; try { doc = await lib.getDocument({ data: Uint8Array.from(bytes), isEvalSupported: false }).promise; } catch (e) { throw new Error(/password/i.test(e.name + e.message) ? 'ملف PDF محمي بكلمة سر' : 'ملف PDF تالف أو غير مدعوم'); }
  const out = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      onPage(i, doc.numPages); const page = await doc.getPage(i), v1 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: Math.min(6, maxSide / Math.max(v1.width, v1.height)) }), c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); await page.render({ canvasContext: g, viewport: v }).promise; page.cleanup();
      out.push(await new Promise(r => c.toBlob(r, 'image/jpeg', 0.93))); c.width = c.height = 0;
    }
  } finally { doc.destroy(); }
  return out;
}
/** أوراق معاينة Excel ({ html, width }) → PDF مصوَّر بصفحات A4. يعيد null إن منع المتصفح التحويل */
export async function sheetsToPdf(sheets, css, title) {
  try {
    const parts = [];
    for (const s of sheets) {
      const W = s.width + 48, probe = document.createElement('div'); probe.style.cssText = `position:fixed;left:-99999px;top:0;width:${W}px`; probe.className = 'xp-page'; probe.dir = 'rtl'; probe.innerHTML = s.html; document.body.appendChild(probe);
      const H = Math.ceil(probe.getBoundingClientRect().height) + 2, body = new XMLSerializer().serializeToString(probe).replace(/position:\s*fixed;[^"]*?width/, 'width'); probe.remove();
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${body}</div></foreignObject></svg>`;
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
      const wide = W > H * 1.05, page = Math.round(W * (wide ? A4[0] / A4[1] : A4[1] / A4[0])), k = Math.min(2.2, 2400 / W);
      for (let y = 0; y < H; y += page) { const c = document.createElement('canvas'); c.width = W * k; c.height = page * k; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, -y * k, W * k, H * k); parts.push({ mime: 'image/jpeg', bytes: fromBase64(c.toDataURL('image/jpeg', 0.9).split(',')[1]) }); }
    }
    return await mergePdf(parts, title);
  } catch (e) { console.warn('pdf', e); return null; }
}
