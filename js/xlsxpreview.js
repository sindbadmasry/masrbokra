/* =========================================================
   معاينة ملف Excel قبل تنزيله: تُرسم من الملف نفسه (الألوان والعرض والدمج والأرقام)
   أي زر تصدير + data-preview يعرض نفس الملف بدل تنزيله، فلا يختلف ما يُعاين عما يُنزَّل
   ========================================================= */
import { unzip, unxml } from './finance/importer.js';
import { sendCard } from './sendfile.js';
import { sheetsToPdf } from './docpdf.js';

/** شكل الورقة عند تحويلها إلى PDF */
export const PAGE_CSS = '.xp-page{position:relative;background:#fff;color:#000;padding:24px;font-family:Arial,sans-serif;box-sizing:border-box}.xp-page *{box-sizing:border-box}.xp-page table{table-layout:fixed;border-collapse:collapse}.xp-page td{padding:1px 5px;line-height:1.35;overflow-wrap:anywhere;white-space:pre-line}.xp-page td.dots{white-space:nowrap;overflow:hidden}.xp-page a{color:#0563C1}.xp-logo{position:absolute;top:24px;left:40px;height:66px}';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MAX_ROWS = 400;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const attr = (s, k) => (s.match(new RegExp(`(?:^|\\s)${k}="([^"]*)"`)) || [])[1];
const blocks = (s, tag) => [...s.matchAll(new RegExp(`<${tag}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g'))].map(m => ({ a: m[1] || '', in: m[2] || '' }));
const inner = (s, tag) => (blocks(s, tag)[0] || { in: '' }).in;
const colNo = (ref) => [...ref.replace(/\d/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const color = (s, tag) => { const m = s.match(new RegExp(`<${tag} rgb="FF([0-9A-Fa-f]{6})"`)); return m ? `#${m[1]}` : ''; };
const BUILTIN = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 14: 'yyyy/mm/dd' };

/** القيمة كما يعرضها Excel بتنسيق الخلية */
export function formatValue(v, code = '') {
  if (typeof v !== 'number') return v;
  const parts = code.split(';'), clean = (c) => c.replace(/\[[^\]]*\]/g, '');
  if (/yy/.test(code)) { const d = new Date(Math.round((v - 25569) * 864e5)), p = (n) => String(n).padStart(2, '0'); return code.replace(/yyyy/, d.getUTCFullYear()).replace(/mm/, p(d.getUTCMonth() + 1)).replace(/dd/, p(d.getUTCDate())); }
  if (v === 0 && parts[2]) return clean(parts[2]).replace(/"/g, '');
  const f = clean(v < 0 && parts[1] ? parts[1] : parts[0]), pct = f.includes('%'), m = f.match(/[#0][#,0]*(?:\.(0+))?/), digits = m && m[1] ? m[1].length : 0;
  if (!m) return String(Math.round(v * 1e6) / 1e6);
  const n = (pct ? v * 100 : v), body = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: m[0].includes(',') });
  const wrap = f.slice(0, m.index).replace(/\\/g, '') + body + f.slice(m.index + m[0].length).replace(/\\/g, '');
  return (v < 0 && !parts[1] ? '-' : '') + wrap;
}

function stylesOf(x) {
  const fmts = new Map(blocks(inner(x, 'numFmts'), 'numFmt').map(f => [attr(f.a, 'numFmtId'), unxml(attr(f.a, 'formatCode'))]));
  const fonts = blocks(inner(x, 'fonts'), 'font').map(f => `font-size:${(f.in.match(/<sz val="([\d.]+)"/) || [0, 11])[1]}pt;${/<b\/>/.test(f.in) ? 'font-weight:700;' : ''}${/<u\/>/.test(f.in) ? 'text-decoration:underline;' : ''}${color(f.in, 'color') ? `color:${color(f.in, 'color')};` : ''}`);
  const fills = blocks(inner(x, 'fills'), 'fill').map(f => color(f.in, 'fgColor') ? `background:${color(f.in, 'fgColor')};` : '');
  const W = { thin: '1px solid', medium: '2px solid', double: '3px double' }, SIDE = { left: 'left', right: 'right', top: 'top', bottom: 'bottom' };
  const borders = blocks(inner(x, 'borders'), 'border').map(b => Object.keys(SIDE).map(s => { const e = blocks(b.in, s)[0], k = e && attr(e.a, 'style'); return k ? `border-${SIDE[s]}:${W[k] || W.thin} ${color(e.in, 'color') || '#999'};` : ''; }).join(''));
  const V = { center: 'middle', top: 'top', bottom: 'bottom' };
  return blocks(inner(x, 'cellXfs'), 'xf').map(f => { const al = (blocks(f.in, 'alignment')[0] || { a: '' }).a, id = attr(f.a, 'numFmtId'); return { code: fmts.get(id) || BUILTIN[id] || '', css: `${fonts[attr(f.a, 'fontId')] || ''}${fills[attr(f.a, 'fillId')] || ''}${borders[attr(f.a, 'borderId')] || ''}text-align:${attr(al, 'horizontal') || 'right'};vertical-align:${V[attr(al, 'vertical')] || 'bottom'};${attr(al, 'wrapText') === '1' ? '' : 'white-space:nowrap;'}` }; });
}

/** ملف xlsx من البرنامج → [{ name, html, width }] */
export async function renderXlsx(bytes) {
  const files = await unzip(bytes), get = async (n) => files.has(n) ? files.get(n)() : '', X = stylesOf(await get('xl/styles.xml'));
  const rels = new Map(blocks(await get('xl/_rels/workbook.xml.rels'), 'Relationship').map(r => [attr(r.a, 'Id'), attr(r.a, 'Target')]));
  let logo = '';
  const img = [...files.keys()].find(n => /^xl\/media\//.test(n));
  if (img) { const b = await files.get(img)(true); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); logo = `<img class="xp-logo" alt="" src="data:image/${/jpe?g$/.test(img) ? 'jpeg' : 'png'};base64,${btoa(s)}">`; }
  const out = [];
  for (const sh of blocks(await get('xl/workbook.xml'), 'sheet')) {
    const x = await get(`xl/${rels.get(attr(sh.a, 'r:id'))}`), cols = [], skip = new Set(), span = new Map(), file = rels.get(attr(sh.a, 'r:id')).split('/').pop(), ext = new Map(blocks(await get(`xl/worksheets/_rels/${file}.rels`), 'Relationship').map(r => [attr(r.a, 'Id'), unxml(attr(r.a, 'Target') || '')])), links = new Map(blocks(inner(x, 'hyperlinks'), 'hyperlink').map(h => [attr(h.a, 'ref'), ext.get(attr(h.a, 'r:id')) || '']));
    blocks(inner(x, 'cols'), 'col').forEach(c => { for (let i = +attr(c.a, 'min'); i <= Math.min(+attr(c.a, 'max'), 60); i++) cols[i - 1] = { w: Math.round((+attr(c.a, 'width') || 9) * 7 + 5), hidden: attr(c.a, 'hidden') === '1' }; });
    blocks(inner(x, 'mergeCells'), 'mergeCell').forEach(m => { const [a, b = a] = attr(m.a, 'ref').split(':'), c1 = colNo(a), c2 = colNo(b), r1 = +a.replace(/\D/g, ''), r2 = +b.replace(/\D/g, ''); span.set(`${r1}_${c1}`, [c2 - c1 + 1, r2 - r1 + 1]); for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) skip.add(`${r}_${c}`); });
    const data = blocks(inner(x, 'sheetData'), 'row'); let last = 0, body = '';
    data.slice(0, MAX_ROWS).forEach(r => {
      const n = +attr(r.a, 'r'), cells = [], ht = +attr(r.a, 'ht');
      blocks(r.in, 'c').forEach(c => { cells[colNo(attr(c.a, 'r'))] = c; });
      while (++last < n) body += `<tr style="height:20px">${cols.map(() => '<td></td>').join('')}</tr>`;
      last = n;
      body += `<tr${ht ? ` style="height:${Math.round(ht * 4 / 3)}px"` : ''}>${Array.from({ length: Math.max(cols.length, cells.length) }, (_, i) => {
        if (skip.has(`${n}_${i}`) || (cols[i] && cols[i].hidden)) return '';
        const c = cells[i], m = span.get(`${n}_${i}`), at = m ? `${m[0] > 1 ? ` colspan="${m[0]}"` : ''}${m[1] > 1 ? ` rowspan="${m[1]}"` : ''}` : '';
        if (!c) return `<td${at}></td>`;
        const s = X[+attr(c.a, 's') || 0] || { css: '', code: '' }, t = attr(c.a, 't'), raw = t === 'inlineStr' ? unxml(inner(c.in, 't')) : unxml(inner(c.in, 'v')), v = t === 'inlineStr' || t === 'str' || raw === '' ? raw : formatValue(Number(raw), s.code), neg = t !== 'inlineStr' && t !== 'str' && Number(raw) < 0 && /\[Red\]/.test(s.code);
        return `<td${at}${/^\.{6,}$/.test(v) ? ' class="dots"' : ''} style="${s.css}${neg ? 'color:#c00;' : ''}"${/^[\d\s.,()%/-]+$/.test(v) ? ' dir="ltr"' : ''}>${/^https:/.test(links.get(attr(c.a, 'r')) || '') ? `<a href="${esc(links.get(attr(c.a, 'r')))}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v).replace(/\n/g, '<br>')}</td>`;
      }).join('')}</tr>`;
    });
    const shown = cols.filter(c => c && !c.hidden), width = shown.reduce((a, c) => a + c.w, 0);
    out.push({ name: unxml(attr(sh.a, 'name')), width, html: `${logo && x.includes('<drawing') ? logo : ''}<table style="width:${width}px"><colgroup>${shown.map(c => `<col style="width:${c.w}px">`).join('')}</colgroup><tbody>${body}</tbody></table>${data.length > MAX_ROWS ? `<p class="xp-more">تظهر أول ${MAX_ROWS} صف من ${data.length}. الملف نفسه فيه كل الصفوف.</p>` : ''}` });
  }
  return out;
}

/* ---------------- الواجهة ---------------- */
let wanted = '', back = null;
if (typeof document !== 'undefined') {
  // آخر زر ضُغط هو الذي يحدد: معاينة أم تنزيل
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-action]'); if (b) wanted = 'preview' in b.dataset ? 'preview' : 'send' in b.dataset ? 'send' : ''; }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.querySelector('.xp')) { e.stopImmediatePropagation(); close(); } }, true);
}
function close() { const x = document.querySelector('.xp'); if (x) x.remove(); document.body.classList.remove('xp-open'); if (back && back.isConnected) back.focus({ preventScroll: true }); }

const pdfOf = (bytes, name) => ({ label: 'PDF', name: name.replace(/\.xlsx$/, '.pdf'), mime: 'application/pdf', make: async () => sheetsToPdf(await renderXlsx(bytes), PAGE_CSS, name.replace(/\.xlsx$/, '')) });
const send = (bytes, name, mail) => sendCard({ formats: [{ label: 'Excel', name, mime: XLSX, bytes }, pdfOf(bytes, name)], mail });
/** يُستدعى مكان التنزيل. يعيد true لو نُزّل الملف، وfalse لو عُرض للمعاينة أو الإرسال. mail: إرسال خاص بهذا الملف */
export function deliverXlsx(bytes, name, download, mail = null) {
  const w = wanted; wanted = ''; if (!w) { download(); return true; }
  if (w === 'send') send(bytes, name, mail); else show(bytes, name, download, mail); return false;
}
/** ملف Word، ومعه صيغ أخرى لنفس المستند عند الإرسال: others [{ label, name, mime, make }] */
export function deliverDocx(bytes, name, download, others = []) {
  const w = wanted; wanted = ''; if (w !== 'send') { download(); return true; }
  sendCard({ formats: [{ label: 'Word', name, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes }, ...others] }); return false;
}

async function show(bytes, name, download, mail) {
  const sheets = await renderXlsx(bytes);
  close(); back = document.activeElement;
  const el = document.createElement('div'); el.className = 'xp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'معاينة ملف Excel');
  el.innerHTML = `<div class="xp-head"><div class="xp-name"><b>معاينة</b><span>${esc(name.replace(/\.xlsx$/, ''))}</span></div><div class="xp-tools"><button type="button" class="icon-btn" data-xp="out" aria-label="تصغير"><i class="fas fa-magnifying-glass-minus"></i></button><button type="button" class="icon-btn" data-xp="in" aria-label="تكبير"><i class="fas fa-magnifying-glass-plus"></i></button><button type="button" class="icon-btn" data-xp="send" title="إرسال" aria-label="إرسال"><i class="fas fa-paper-plane"></i></button><button type="button" class="btn btn-success btn-sm" data-xp="save"><i class="fas fa-download"></i> تنزيل Excel</button><button type="button" class="icon-btn" data-xp="close" aria-label="إغلاق"><i class="fas fa-times"></i></button></div></div><div class="xp-body" tabindex="0"><div class="xp-page" dir="rtl"></div></div>${sheets.length > 1 ? `<div class="xp-tabs" role="tablist">${sheets.map((s, i) => `<button type="button" role="tab" data-xp="tab" data-i="${i}">${esc(s.name)}</button>`).join('')}</div>` : ''}`;
  document.body.appendChild(el); document.body.classList.add('xp-open');
  const body = el.querySelector('.xp-body'), page = el.querySelector('.xp-page'); let zoom = 1;
  const scale = (z) => { zoom = Math.min(2, Math.max(0.35, z)); page.style.zoom = zoom; };
  const tab = (i) => { const s = sheets[i]; page.innerHTML = s.html; page.style.width = `${s.width + 48}px`; el.querySelectorAll('[role="tab"]').forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', k === i); }); scale(Math.min(1, (body.clientWidth - 24) / (s.width + 48))); body.scrollTop = 0; };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-xp]'); if (!b) return; const k = b.dataset.xp; if (k === 'close') close(); else if (k === 'save') download(); else if (k === 'send') { close(); send(bytes, name, mail); } else if (k === 'tab') tab(+b.dataset.i); else scale(zoom * (k === 'in' ? 1.25 : 0.8)); });
  tab(0); el.querySelector('[data-xp="close"]').focus();
}
