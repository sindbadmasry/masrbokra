/* =========================================================
   كتابة ملفات Word (.docx) و Excel (.xlsx) حقيقية بدون أي مكتبة خارجية
   (تعمل بدون إنترنت). المدخل "نموذج مستند" موحد من doctemplates.js:
   {
     orientation: 'landscape' | 'portrait',
     palette?: { primary, tint, zebra, sub, grand, accent, box },  // ألوان المستند (الافتراضي كحلي)
     fontScale?: 0.9 | 1 | 1.12,           // حجم الخط في Word
     letterhead?: false,                   // إخفاء الترويسة
     noFooter?, pageBorder?, certificate?, // الشهادات: إطار للصفحة وبدون تذييل
     xlsxBlocks?: [...],                   // كتل Excel إن اختلفت عن Word
     header: { org, reg, ministry, en },   // ترويسة الجمعية
     docLine: { ref, date },               // سطر الرقم والتاريخ
     title, showTitle, subtitle,
     blocks: [
       { kind: 'meta', items: [[label, value], ...] },
       { kind: 'para', text, bold?, align?, size?, underline?, box? },
       { kind: 'heading', text },
       { kind: 'fields', cols: 1|2, items: [{ label, value, wide?, tall?, ltr? }] },   // استمارة
       { kind: 'bullets', items: [text], ordered?, leads?: [text] },                   // قائمة (leads: "مادة (1):")
       { kind: 'table', columns: [{ label, width, num?, money?, center?, strong?, ltr? }],
         rows: [{ type: 'data'|'section'|'subtotal'|'total', id?, stripe?, cells: [{ v, f?, span?, money?, vMerge?, bold? }] }] },
       // في Word فقط (يتجاهلها Excel):
       { kind: 'subheading', text, minor? },
       { kind: 'pagebreak' },
       { kind: 'cert', title, intro, name, text, date, signatures },                    // صفحة شهادة
       { kind: 'kpis', items: [{ label, value, note? }] },
       { kind: 'images', items: [{ bytes, type: 'png'|'jpeg', w, h, caption? }], captions? }
     ],
     signatures: [{ label, name }],
     footer: 'نص التذييل'
   }
   f(X) دالة ترجع معادلة Excel: X.c(colIndex, rowId?) يرجع مرجع الخلية مثل "D7"،
   و X.range(colIndex, fromId, toId) يرجع "D5:D9".
   ========================================================= */

/* ---------------- ZIP (بدون ضغط) ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const enc = new TextEncoder();

/** files: [[name, string|Uint8Array], ...] → Uint8Array */
export function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  const dosTime = 0, dosDate = ((2024 - 1980) << 9) | (1 << 5) | 1;
  for (const [name, content] of files) {
    const data = typeof content === 'string' ? enc.encode(content) : content;
    const nameBytes = enc.encode(name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // أسماء UTF-8
    local.setUint16(8, 0, true);      // بدون ضغط
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, data);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, dosTime, true);
    cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cenSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of all) { out.set(p, pos); pos += p.length; }
  return out;
}

/* ---------------- أدوات مشتركة ---------------- */

export function xml(s) {
  return String(s == null ? '' : s)
    // حذف محارف التحكم غير المسموحة في XML
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const numFmt2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** نص الخلية كما يظهر في Word والطباعة */
export function cellText(cell, col = {}) {
  const v = cell.v;
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return (cell.money ?? col.money) ? numFmt2.format(v) : numFmt.format(v);
  return String(v);
}

export function colLetter(i) {
  let s = '';
  i += 1;
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

/** ألوان المستندات (متطابقة مع الطباعة والمحرر) */
const DEFAULT_C = { maroon: '7A1F1F', navy: '1E3A5F', navyTint: 'E8EEF6', zebra: 'F7F9FC', sub: 'EEF2F7', grand: 'DCE4EF', border: '94A3B8', gray: '475569', light: '64748B', box: 'F3F6FA' };
let C = DEFAULT_C;
let SCALE = 1;

/** ألوان المستند وحجم خطه حسب اختيار المستخدم (قبل كتابة كل ملف) */
function useStyle(model = {}) {
  const p = model.palette;
  C = p ? { ...DEFAULT_C, navy: p.primary, navyTint: p.tint, zebra: p.zebra, sub: p.sub, grand: p.grand, maroon: p.accent, box: p.box || DEFAULT_C.box } : DEFAULT_C;
  SCALE = Number(model.fontScale) > 0 ? Number(model.fontScale) : 1;
}

/**
 * توزيع حقول الاستمارة على صفوف (مشترك بين الطباعة وWord وExcel):
 * حقلان في كل صف، والحقل العريض أو الأخير المنفرد يمتد على عرض الصف (span = 3)
 */
export function fieldRows(items, per = 2) {
  const rows = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    if (cur.length === 1 && per === 2) cur[0].span = 3;
    rows.push(cur);
    cur = [];
  };
  for (const item of items || []) {
    if (per === 1) { rows.push([{ item, span: 1 }]); continue; }
    if (item.wide) { flush(); rows.push([{ item, span: 3 }]); continue; }
    cur.push({ item, span: 1 });
    if (cur.length === 2) flush();
  }
  flush();
  return rows;
}

/* =========================================================
   Word (.docx)
   ========================================================= */

const FONT = 'Arial';
const rPr = ({ bold, size = 22, color, underline, rtl = true } = {}) => {
  const sz = Math.max(2, Math.round(size * SCALE));
  return `<w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/>${bold ? '<w:b/><w:bCs/>' : ''}${underline ? '<w:u w:val="single"/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>${rtl ? '<w:rtl/>' : ''}</w:rPr>`;
};

function runs(text, opts) {
  return String(text == null ? '' : text).split('\n')
    .map((line, i) => `${i ? '<w:r><w:br/></w:r>' : ''}<w:r>${rPr(opts)}<w:t xml:space="preserve">${xml(line)}</w:t></w:r>`).join('');
}

/**
 * فقرة عربية. في فقرات bidi يعكس Word معنى left/right:
 * "left" = بداية السطر = اليمين، و"right" = اليسار.
 */
function para(text, { align = 'right', bold, size, color, after = 80, before = 0, underline, keepNext, border, shade, rtl = true, line, ind } = {}) {
  let jc;
  if (!rtl) jc = align === 'center' ? 'center' : align === 'right' ? 'right' : 'left';
  else jc = align === 'center' ? 'center' : align === 'left' ? 'right' : (align === 'both' || align === 'justify') ? 'both' : 'left';
  const bdr = border ? `<w:pBdr>${border}</w:pBdr>` : '';
  const shd = shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>` : '';
  return `<w:p><w:pPr>${keepNext ? '<w:keepNext/>' : ''}${bdr}${shd}${rtl ? '<w:bidi/>' : ''}<w:spacing w:before="${before}" w:after="${after}"${line ? ` w:line="${line}" w:lineRule="auto"` : ''}/>${ind ? `<w:ind w:left="${ind}"/>` : ''}<w:jc w:val="${jc}"/>${rPr({ bold, size, color, underline, rtl })}</w:pPr>${runs(text, { bold, size, color, underline, rtl })}</w:p>`;
}

/** فقرة من عدة أجزاء بتنسيقات مختلفة (مثل "مادة (1):" بخط عريض ثم النص) */
function richPara(segs, { align = 'justify', size = 22, after = 80, before = 0, line, keepNext } = {}) {
  const jc = align === 'center' ? 'center' : align === 'left' ? 'right' : (align === 'both' || align === 'justify') ? 'both' : 'left';
  return `<w:p><w:pPr>${keepNext ? '<w:keepNext/>' : ''}<w:bidi/><w:spacing w:before="${before}" w:after="${after}"${line ? ` w:line="${line}" w:lineRule="auto"` : ''}/><w:jc w:val="${jc}"/></w:pPr>${segs.map(x => runs(x.text, { bold: x.bold, size, color: x.color })).join('')}</w:p>`;
}

const PAGE_BREAK = '<w:p><w:pPr><w:bidi/><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>';

const NO_BORDERS = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
const BORDERS = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="${C.border}"/>`).join('') + '</w:tblBorders>';

function tableXml(widths, rows, { borders = true, headerRows = 0, cellMar = 80, bordersXml, keepTogether } = {}) {
  const total = widths.reduce((s, w) => s + w, 0);
  const grid = widths.map(w => `<w:gridCol w:w="${Math.round(w)}"/>`).join('');
  const body = rows.map((r, ri) => {
    let ci = 0;
    const cells = r.cells.map(c => {
      const span = c.span || 1;
      const w = widths.slice(ci, ci + span).reduce((s, x) => s + x, 0);
      ci += span;
      const shade = c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>` : '';
      const tcB = c.topBorder ? `<w:tcBorders><w:top w:val="double" w:sz="4" w:space="0" w:color="${C.navy}"/></w:tcBorders>` : '';
      const vm = c.vMerge === 'restart' ? '<w:vMerge w:val="restart"/>' : c.vMerge ? '<w:vMerge/>' : '';
      // جدول قصير يبقى في صفحة واحدة: كل صف (عدا الأخير) مرتبط بما بعده
      const keepNext = keepTogether && ri < rows.length - 1;
      return `<w:tc><w:tcPr><w:tcW w:w="${Math.round(w)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${vm}${tcB}${shade}<w:vAlign w:val="${c.vAlign || 'center'}"/></w:tcPr>${c.xml || para(c.text, { align: c.align, bold: c.bold, size: c.size || 20, color: c.color, after: 0, rtl: c.rtl !== false, keepNext })}</w:tc>`;
    }).join('');
    const trPr = `<w:trPr><w:cantSplit/>${ri < headerRows ? '<w:tblHeader/>' : ''}${r.height ? `<w:trHeight w:val="${r.height}" w:hRule="atLeast"/>` : ''}</w:trPr>`;
    return `<w:tr>${trPr}${cells}</w:tr>`;
  }).join('');
  return `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="${Math.round(total)}" w:type="dxa"/><w:jc w:val="center"/>${bordersXml || (borders ? BORDERS : NO_BORDERS)}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="50" w:type="dxa"/><w:left w:w="${cellMar}" w:type="dxa"/><w:bottom w:w="50" w:type="dxa"/><w:right w:w="${cellMar}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
}

function imageXml(rid, cx, cy, id = 1, name = 'logo') {
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${name}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

const fieldRun = (instr, size) => `<w:r>${rPr({ size, color: C.light })}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr({ size, color: C.light })}<w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r>${rPr({ size, color: C.light })}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr({ size, color: C.light })}<w:t>1</w:t></w:r><w:r>${rPr({ size, color: C.light })}<w:fldChar w:fldCharType="end"/></w:r>`;

/** model → Uint8Array (docx). logo: Uint8Array (PNG) اختياري */
export function buildDocx(model, { logo } = {}) {
  useStyle(model);
  const land = model.orientation !== 'portrait';
  const pageW = land ? 16838 : 11906, pageH = land ? 11906 : 16838;
  const cert = !!model.certificate;
  const margin = cert ? 1100 : land ? 680 : 850;
  const usable = pageW - margin * 2;
  const out = [];
  const h = model.header || {};
  const EMU = 635; // لكل twip
  const media = [];
  const picture = (img, maxCx, maxCy) => {
    const n = media.length + 1;
    const ext = img.type === 'png' ? 'png' : 'jpg';
    media.push({ rid: `rIdImg${n}`, path: `media/img${n}.${ext}`, bytes: img.bytes });
    const ratio = img.w && img.h ? img.h / img.w : 0.6;
    let cx = Math.round(maxCx), cy = Math.round(maxCx * ratio);
    if (cy > maxCy) { cy = Math.round(maxCy); cx = Math.round(maxCy / ratio); }
    return `<w:p><w:pPr><w:bidi/><w:spacing w:before="60" w:after="40"/><w:jc w:val="center"/></w:pPr>${imageXml(`rIdImg${n}`, cx, cy, 100 + n, `img${n}`)}</w:p>`;
  };
  const GAP_BORDERS = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="24" w:space="0" w:color="FFFFFF"/>`).join('') + '</w:tblBorders>';

  // الترويسة: العربي يميناً، الشعار في المنتصف، الإنجليزي يساراً (يمكن إخفاؤها للطباعة على ورق مطبوع الترويسة)
  if (model.letterhead !== false && !cert) {
    const logoCell = logo ? `<w:p><w:pPr><w:bidi/><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr>${imageXml('rIdLogo', 731520, 731520)}</w:p>` : para('', { after: 0 });
    out.push(tableXml([usable * 0.4, usable * 0.2, usable * 0.4], [{
      cells: [
        { xml: para(h.org || '', { bold: true, size: 30, after: 20, color: C.maroon }) + para(h.reg || '', { size: 19, after: 0, color: C.gray }) + para(h.ministry || '', { size: 19, after: 0, color: C.gray }) },
        { xml: logoCell },
        { xml: para(h.en || '', { bold: true, size: 24, after: 20, color: C.maroon, rtl: false, align: 'left' }) + para('Reg. No. 5198 / 2013', { size: 17, after: 0, color: C.gray, rtl: false, align: 'left' }) }
      ]
    }], { borders: false, cellMar: 40 }));
    // خط مزدوج بلون الهوية
    out.push(para('', { after: 60, size: 6, border: `<w:bottom w:val="double" w:sz="6" w:space="1" w:color="${C.maroon}"/>` }));
  } else if (!cert) out.push(para('', { after: 400 }));

  const dl = model.docLine || {};
  if (dl.ref || dl.date) {
    out.push(tableXml([usable / 2, usable / 2], [{
      cells: [
        { xml: dl.ref ? `<w:p><w:pPr><w:bidi/><w:spacing w:after="0"/></w:pPr><w:r>${rPr({ bold: true, size: 20, color: C.navy })}<w:t xml:space="preserve">الرقم: </w:t></w:r><w:r>${rPr({ size: 20 })}<w:t xml:space="preserve">${xml(dl.ref)}</w:t></w:r></w:p>` : para('', { after: 0 }) },
        { xml: dl.date ? `<w:p><w:pPr><w:bidi/><w:spacing w:after="0"/><w:jc w:val="right"/></w:pPr><w:r>${rPr({ bold: true, size: 20, color: C.navy })}<w:t xml:space="preserve">التاريخ: </w:t></w:r><w:r>${rPr({ size: 20 })}<w:t xml:space="preserve">${xml(dl.date)}</w:t></w:r></w:p>` : para('', { after: 0 }) }
      ]
    }], { borders: false, cellMar: 20 }));
  }

  if (model.showTitle !== false && model.title) out.push(para(model.title, { align: 'center', bold: true, size: 32, before: 160, after: 40, color: C.navy }));
  if (model.subtitle) out.push(para(model.subtitle, { align: 'center', bold: true, size: 23, after: 160, color: C.gray }));
  if ((model.showTitle === false || !model.title) && !cert) out.push(para('', { after: 120 }));

  const blocks = model.blocks || [];
  let certN = 0;
  for (const [bi, b] of blocks.entries()) {
    if (b.kind === 'heading') out.push(para(b.text, { bold: true, size: 24, before: 200, after: 80, color: C.navy, keepNext: true, border: `<w:bottom w:val="single" w:sz="6" w:space="2" w:color="${C.navyTint}"/>` }));
    else if (b.kind === 'subheading') out.push(para(b.text, { bold: true, size: b.minor ? 20 : 22, before: b.minor ? 80 : 140, after: 60, color: b.minor ? C.gray : C.navy, keepNext: true }));
    else if (b.kind === 'para') {
      if (!String(b.text || '').trim()) continue;
      const box = b.box ? { border: ['top', 'left', 'bottom', 'right'].map(s => `<w:${s} w:val="single" w:sz="4" w:space="4" w:color="${C.border}"/>`).join(''), shade: C.box } : {};
      const sm = b.size === 'sm';
      // فقرة تمهيدية تسبق جدولاً أو قائمة تبقى معه في الصفحة نفسها
      const keepNext = ['table', 'bullets', 'kpis'].includes(blocks[bi + 1]?.kind);
      out.push(para(b.text, { align: b.align || 'justify', bold: b.bold, size: b.size === 'lg' ? 26 : sm ? 19 : 23, after: b.box ? 200 : sm ? 100 : 140, before: b.box ? 120 : 0, underline: b.underline, line: sm ? 260 : 300, color: b.box ? C.navy : sm ? C.gray : undefined, keepNext, ...box }));
    } else if (b.kind === 'bullets') {
      (b.items || []).forEach((t, i) => {
        if (!String(t || '').trim()) return;
        if (b.leads) out.push(richPara([{ text: `${b.leads[i]} `, bold: true, color: C.navy }, { text: t }], { size: 23, after: 110, line: 300 }));
        else out.push(para(`${b.ordered ? `${i + 1}. ` : '•  '}${t}`, { align: 'justify', size: 22, after: 70, line: 280, ind: 240 }));
      });
      out.push(para('', { after: 40, size: 8 }));
    } else if (b.kind === 'fields') {
      // استمارة: عنوان الحقل مظلل وقيمته بجواره، والحقول الطويلة بارتفاع يسمح بالكتابة باليد
      const one = b.cols === 1;
      const widths = one ? [usable * 0.26, usable * 0.74] : [usable * 0.16, usable * 0.34, usable * 0.16, usable * 0.34];
      const rows = fieldRows(b.items, one ? 1 : 2).map(r => ({
        height: r.some(x => x.item.tall) ? 1150 : 470,
        cells: r.flatMap(x => {
          const v = x.item.tall ? 'top' : 'center';
          return [
            { text: x.item.label, bold: true, size: 20, color: C.navy, fill: C.navyTint, vAlign: v },
            { text: x.item.value, size: 21, span: one ? 1 : x.span, rtl: !x.item.ltr, align: 'right', vAlign: v }
          ];
        })
      }));
      if (rows.length) out.push(tableXml(widths, rows, { keepTogether: rows.length <= 12 }));
      out.push(para('', { after: 100 }));
    } else if (b.kind === 'pagebreak') {
      out.push(PAGE_BREAK);
    } else if (b.kind === 'cert') {
      certN += 1;
      if (model.letterhead !== false) {
        if (logo) out.push(`<w:p><w:pPr><w:bidi/><w:spacing w:after="60"/><w:jc w:val="center"/></w:pPr>${imageXml('rIdLogo', 868680, 868680, 300 + certN, `logo${certN}`)}</w:p>`);
        out.push(para(h.org || '', { align: 'center', bold: true, size: 32, after: 0, color: C.maroon }));
        out.push(para([h.reg, h.ministry].filter(Boolean).join(' — '), { align: 'center', size: 19, after: 240, color: C.gray }));
      }
      out.push(para(b.title || '', { align: 'center', bold: true, size: 64, before: 120, after: 220, color: C.navy }));
      if (b.intro) out.push(para(b.intro, { align: 'center', size: 28, after: 140 }));
      out.push(para(b.name || '....................................................', { align: 'center', bold: true, size: 48, after: 180, color: b.name ? C.maroon : C.light }));
      if (b.text) out.push(para(b.text, { align: 'center', size: 28, after: 160, line: 340 }));
      if (b.date) out.push(para(b.date, { align: 'center', size: 22, after: 300, color: C.gray }));
      const cs = (b.signatures || []).filter(s => s.label);
      if (cs.length) {
        out.push(tableXml(Array(cs.length).fill(usable / cs.length), [{
          cells: cs.map(s => ({
            xml: para(s.label, { align: 'center', bold: true, size: 22, after: 420, color: C.navy })
              + para('..............................', { align: 'center', size: 22, after: 40, color: C.light })
              + para(s.name || '', { align: 'center', size: 22, after: 0 })
          }))
        }], { borders: false }));
      }
    } else if (b.kind === 'kpis') {
      const items = b.items || [];
      if (!items.length) continue;
      const per = items.length % 3 === 0 || items.length > 4 ? 3 : items.length;
      const rows = [];
      for (let i = 0; i < items.length; i += per) {
        const slice = items.slice(i, i + per);
        while (slice.length < per) slice.push(null);
        rows.push({
          cells: slice.map(it => it ? {
            fill: C.box,
            xml: para(it.value, { align: 'center', bold: true, size: 30, after: 0, color: C.navy })
              + para(it.label, { align: 'center', bold: true, size: 18, after: it.note ? 0 : 40, color: C.gray })
              + (it.note ? para(it.note, { align: 'center', size: 16, after: 40, color: C.light }) : '')
          } : { xml: para('', { after: 0 }) })
        });
      }
      out.push(tableXml(Array(per).fill(usable / per), rows, { bordersXml: GAP_BORDERS, cellMar: 60 }));
      out.push(para('', { after: 60, size: 8 }));
    } else if (b.kind === 'images') {
      const items = (b.items || []).filter(it => it && it.bytes && it.bytes.length);
      if (!items.length) continue;
      const cap = (it) => (b.captions && it.caption ? para(it.caption, { align: 'center', size: 18, after: 60, color: C.gray }) : '');
      if (items.length === 1) {
        const it = items[0];
        out.push(picture(it, usable * EMU * (b.captions ? 0.7 : 1), (b.captions ? 9 : 8.5) * 360000) + cap(it));
      } else {
        const w = usable / items.length;
        out.push(tableXml(Array(items.length).fill(w), [{ cells: items.map(it => ({ xml: picture(it, (w - 240) * EMU, 7 * 360000) + (cap(it) || para('', { after: 0 })), vAlign: 'top' })) }], { borders: false, cellMar: 60 }));
      }
    } else if (b.kind === 'meta') {
      const items = (b.items || []).filter(([, v]) => String(v ?? '').trim() !== '');
      if (!items.length) continue;
      const per = items.length > 2 ? 3 : items.length;
      const rows = [];
      for (let i = 0; i < items.length; i += per) {
        const slice = items.slice(i, i + per);
        while (slice.length < per) slice.push(null);
        rows.push({ cells: slice.map(it => ({ xml: it ? `<w:p><w:pPr><w:bidi/><w:spacing w:after="40"/></w:pPr><w:r>${rPr({ bold: true, size: 22, color: C.navy })}<w:t xml:space="preserve">${xml(it[0])}: </w:t></w:r><w:r>${rPr({ size: 22 })}<w:t xml:space="preserve">${xml(it[1])}</w:t></w:r></w:p>` : para('') })) });
      }
      out.push(tableXml(Array(per).fill(usable / per), rows, { borders: false }));
      out.push(para('', { after: 60 }));
    } else if (b.kind === 'table') {
      const cols = b.columns;
      const tw = cols.reduce((s, c) => s + (c.width || 1), 0);
      const widths = cols.map(c => usable * (c.width || 1) / tw);
      const small = cols.length > 9 ? 17 : 19;
      const head = { cells: cols.map(c => ({ text: c.label, bold: true, align: 'center', fill: C.navy, color: 'FFFFFF', size: small })) };
      const rows = (b.rows || []).map(r => {
        const fill = r.type === 'section' ? C.navyTint : r.type === 'subtotal' ? C.sub : r.type === 'total' ? C.grand : r.stripe ? C.zebra : null;
        const bold = r.type !== 'data';
        let ci = 0;
        return {
          cells: r.cells.map(c => {
            const col = cols[ci] || {};
            ci += c.span || 1;
            const isNum = typeof c.v === 'number' || col.num;
            const strong = r.type === 'data' && col.strong;
            return {
              text: cellText(c, col), span: c.span, fill, bold: bold || strong || !!c.bold, size: small, vMerge: c.vMerge,
              color: r.type === 'section' || strong ? C.navy : undefined,
              align: r.type === 'section' ? 'right' : isNum || col.center ? 'center' : 'right',
              topBorder: r.type === 'total' && r.id === 'grand'
            };
          })
        };
      });
      out.push(tableXml(widths, [head, ...rows], { headerRows: 1, keepTogether: rows.length <= 12 }));
      out.push(para('', { after: 80 }));
    }
  }

  const signs = (model.signatures || []).filter(s => s.label);
  if (signs.length) {
    out.push(para('', { after: 240 }));
    out.push(tableXml(Array(signs.length).fill(usable / signs.length), [
      {
        cells: signs.map(s => ({
          xml: para(s.label, { align: 'center', bold: true, size: 22, after: 560, color: C.navy })
            + para('..............................', { align: 'center', size: 22, after: 40, color: C.light })
            + para(s.name || '', { align: 'center', size: 22, after: 0 })
        }))
      }
    ], { borders: false }));
  }

  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="${C.border}"/></w:pBdr><w:bidi/><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr><w:r>${rPr({ size: 16, color: C.light })}<w:t xml:space="preserve">${xml(model.footer || '')}   |   صفحة </w:t></w:r>${fieldRun('PAGE', 16)}<w:r>${rPr({ size: 16, color: C.light })}<w:t xml:space="preserve"> من </w:t></w:r>${fieldRun('NUMPAGES', 16)}</w:p></w:ftr>`;

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${out.join('')}${sectPr(model, { land, pageW, pageH, margin, cert })}</w:body></w:document>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}" w:eastAsia="${FONT}"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="ar-EG" w:bidi="ar-EG"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:bidi/><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:bidi/></w:pPr><w:rPr><w:rtl/></w:rPr></w:style></w:styles>`;

  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="720"/><w:compat><w:doNotExpandShiftReturn/><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', coreProps(model.title)],
    ['word/document.xml', document],
    ['word/styles.xml', styles],
    ['word/settings.xml', settings],
    ['word/footer1.xml', footer],
    ['word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/><Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>${logo ? '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/>' : ''}${media.map(m => `<Relationship Id="${m.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.path}"/>`).join('')}</Relationships>`]
  ];
  if (logo) files.push(['word/media/logo.png', logo]);
  media.forEach(m => files.push(['word/' + m.path, m.bytes]));
  return zip(files);
}

/** إعدادات الصفحة: المقاس والهوامش والتذييل، وإطار الشهادات */
function sectPr(model, { land, pageW, pageH, margin, cert }) {
  const footerRef = model.noFooter ? '' : '<w:footerReference w:type="default" r:id="rIdFooter"/>';
  const top = cert ? 1000 : land ? 600 : 720, bottom = cert ? 1000 : land ? 700 : 900;
  const side = (n, val, sz, color) => `<w:${n} w:val="${val}" w:sz="${sz}" w:space="22" w:color="${color}"/>`;
  const borders = model.pageBorder ? `<w:pgBorders w:offsetFrom="page">${['top', 'left', 'bottom', 'right'].map(n => side(n, 'thinThickSmallGap', 24, C.navy)).join('')}</w:pgBorders>` : '';
  return `<w:sectPr>${footerRef}<w:pgSz w:w="${pageW}" w:h="${pageH}"${land ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${top}" w:right="${margin}" w:bottom="${bottom}" w:left="${margin}" w:header="360" w:footer="360" w:gutter="0"/>${borders}${cert ? '<w:vAlign w:val="center"/>' : ''}<w:bidi/></w:sectPr>`;
}

function coreProps(title) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(title || '')}</dc:title><dc:creator>جمعية مصر بكرة للتنمية</dc:creator></cp:coreProperties>`;
}

/* =========================================================
   Excel (.xlsx)
   ========================================================= */

/** سجل أنماط Excel: كل نمط يُعرَّف بخصائصه ويُعاد رقمه (بدون تكرار) */
/** أنماط الخلايا. palette وnumFmts للملفات المالية متعددة الأوراق (finance/workbook.js) */
export function styleRegistry({ palette, numFmts = [] } = {}) {
  const P = palette ? { border: 'B6C2D1', navy: palette.primary, maroon: palette.accent } : C;
  const fonts = [], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], borders = [], xfs = [];
  const idx = (list, x) => { let i = list.indexOf(x); if (i < 0) { list.push(x); i = list.length - 1; } return i; };
  const font = ({ bold, size = 11, color, underline } = {}) => idx(fonts, `<font>${bold ? '<b/>' : ''}${underline ? '<u/>' : ''}<sz val="${size}"/>${color ? `<color rgb="FF${color}"/>` : ''}<name val="Arial"/><family val="2"/></font>`);
  const fill = (rgb) => rgb ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
  const side = (s) => `<${s.name} style="${s.style}"><color rgb="FF${s.color}"/></${s.name}>`;
  const border = (kind) => {
    if (kind === 'thin') return idx(borders, `<border>${['left', 'right', 'top', 'bottom'].map(n => side({ name: n, style: 'thin', color: P.border })).join('')}<diagonal/></border>`);
    if (kind === 'grand') return idx(borders, `<border>${side({ name: 'left', style: 'thin', color: P.border })}${side({ name: 'right', style: 'thin', color: P.border })}${side({ name: 'top', style: 'double', color: P.navy })}${side({ name: 'bottom', style: 'thin', color: P.border })}<diagonal/></border>`);
    if (kind === 'rule') return idx(borders, `<border><left/><right/><top/>${side({ name: 'bottom', style: 'double', color: P.maroon })}<diagonal/></border>`);
    if (kind === 'boxTop' || kind === 'boxBottom') return idx(borders, `<border>${side({ name: 'left', style: 'thin', color: P.border })}${side({ name: 'right', style: 'thin', color: P.border })}${kind === 'boxTop' ? side({ name: 'top', style: 'medium', color: P.navy }) + '<bottom/>' : '<top/>' + side({ name: 'bottom', style: 'thin', color: P.border })}<diagonal/></border>`);
    return idx(borders, '<border><left/><right/><top/><bottom/><diagonal/></border>');
  };
  border('none'); font({});
  const map = new Map();
  const xf = ({ font: f = {}, fill: fl, border: b = 'none', numFmt = 0, h = 'right', v = 'center', wrap = true } = {}) => {
    const key = JSON.stringify([f, fl, b, numFmt, h, v, wrap]);
    if (map.has(key)) return map.get(key);
    const s = `<xf numFmtId="${numFmt}" fontId="${font(f)}" fillId="${fill(fl)}" borderId="${border(b)}" xfId="0"${numFmt ? ' applyNumberFormat="1"' : ''} applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="${v}"${wrap ? ' wrapText="1"' : ''} readingOrder="2"/></xf>`;
    xfs.push(s);
    map.set(key, xfs.length - 1);
    return xfs.length - 1;
  };
  xf({ wrap: false }); // النمط 0
  const toXml = () => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.map(([id, code]) => `<numFmt numFmtId="${id}" formatCode="${xml(code)}"/>`).join('')}</numFmts>` : ''}<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${numFmts.length ? '<dxfs count="1"><dxf><font><b/><color rgb="FFB91C1C"/></font><fill><patternFill><bgColor rgb="FFFEE2E2"/></patternFill></fill></dxf></dxfs>' : ''}</styleSheet>`;
  return { xf, toXml };
}

/** اسم ورقة صالح في Excel */
export function sheetName(s) {
  return (String(s || 'ورقة1').replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31)) || 'ورقة1';
}

/** model → Uint8Array (xlsx) — الأرقام المحسوبة تُكتب كمعادلات حقيقية مع قيمها */
export function buildXlsx(model, { logo } = {}) {
  useStyle(model);
  const S = styleRegistry();
  const blocks = model.xlsxBlocks || model.blocks || [];
  const head = model.letterhead !== false;
  if (!head) logo = null;
  const tables = blocks.filter(b => b.kind === 'table');
  const N = Math.max(4, ...tables.map(t => t.columns.length));
  const land = model.orientation !== 'portrait';

  // عرض الأعمدة: من أوسع جدول في كل عمود (بالأحرف)
  const widths = Array(N).fill(5);
  for (const t of tables) {
    const tw = t.columns.reduce((s, c) => s + (c.width || 1), 0);
    const scale = Math.max(land ? 150 : 95, t.columns.length * 12) / tw;
    t.columns.forEach((c, i) => { widths[i] = Math.max(widths[i], Math.min(70, Math.max(5, (c.width || 1) * scale))); });
  }
  if (!tables.length) widths.fill((land ? 150 : 95) / N);
  const totalWidth = widths.reduce((s, w) => s + w, 0);

  const rows = [];      // [{ r, height, cells: [{ c, s, v?, f?, str? }] }]
  const merges = [];
  let r = 0;
  const addRow = (cells, height) => { r += 1; rows.push({ r, height, cells }); return r; };
  const mergeAll = (row) => merges.push(`A${row}:${colLetter(N - 1)}${row}`);
  const heightFor = (text, chars, lineH = 15) => {
    const lines = String(text || '').split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / Math.max(8, chars))), 0);
    return Math.min(400, Math.max(1, lines) * lineH + 5);
  };
  const half = Math.max(1, Math.floor(N / 2));

  // الترويسة (العربي يميناً والشعار يساراً)
  const h = model.header || {};
  if (head) {
    const t1 = addRow([{ c: 0, s: S.xf({ font: { bold: true, size: 15, color: C.maroon }, wrap: false }), str: h.org || '' }], 24);
    const t2 = addRow([{ c: 0, s: S.xf({ font: { size: 10, color: C.gray }, wrap: false }), str: h.reg || '' }], 16);
    const t3 = addRow([{ c: 0, s: S.xf({ font: { size: 10, color: C.gray }, wrap: false }), str: h.ministry || '' }], 16);
    [t1, t2, t3].forEach(x => merges.push(`A${x}:${colLetter(half - 1)}${x}`));
    const ruleStyle = S.xf({ border: 'rule' });
    addRow(Array.from({ length: N }, (_, c) => ({ c, s: ruleStyle })), 8);
  }
  const dl = model.docLine || {};
  if (dl.ref || dl.date) {
    const cells = [];
    if (dl.ref) cells.push({ c: 0, s: S.xf({ font: { bold: true, color: C.navy }, wrap: false }), str: `الرقم: ${dl.ref}` });
    if (dl.date) cells.push({ c: N - 1, s: S.xf({ font: { bold: true, color: C.navy }, h: 'left', wrap: false }), str: `التاريخ: ${dl.date}` });
    addRow(cells, 20);
  }
  if ((model.showTitle !== false || model.xlsxBlocks) && model.title) { const t = addRow([{ c: 0, s: S.xf({ font: { bold: true, size: 16, color: C.navy }, h: 'center' }), str: model.title }], 28); mergeAll(t); }
  if (model.subtitle) { const t = addRow([{ c: 0, s: S.xf({ font: { bold: true, size: 12, color: C.gray }, h: 'center' }), str: model.subtitle }], 20); mergeAll(t); }

  let printTitleRow = null;
  for (const b of blocks) {
    if (b.kind === 'heading') {
      addRow([]);
      const t = addRow([{ c: 0, s: S.xf({ font: { bold: true, size: 12, color: C.navy } }), str: b.text }], 20);
      mergeAll(t);
    } else if (b.kind === 'para') {
      if (!String(b.text || '').trim()) continue;
      const hAlign = b.align === 'center' ? 'center' : b.align === 'left' ? 'left' : b.align === 'right' ? 'right' : 'justify';
      const st = S.xf({ font: { bold: b.bold, size: b.size === 'lg' ? 12 : 11, color: b.box ? C.navy : undefined, underline: b.underline }, fill: b.box ? C.box : undefined, border: b.box ? 'thin' : 'none', h: hAlign, v: 'top' });
      if (b.box) addRow([]);
      const t = addRow(Array.from({ length: N }, (_, c) => c === 0 ? { c, s: st, str: b.text } : { c, s: st }), heightFor(b.text, totalWidth * 1.15, b.size === 'lg' ? 17 : 15));
      mergeAll(t);
    } else if (b.kind === 'meta') {
      const items = (b.items || []).filter(([, v]) => String(v ?? '').trim() !== '');
      for (const [label, value] of items) {
        const t = addRow([{ c: 0, s: S.xf({}), str: `${label}: ${value}` }]);
        mergeAll(t);
      }
    } else if (b.kind === 'fields') {
      // الاستمارة: عنوان الحقل في خلية مظللة وقيمته في الخلايا التالية (حقلان في كل صف)
      addRow([], 6);
      const lbl = S.xf({ font: { bold: true, color: C.navy }, fill: C.navyTint, border: 'thin' });
      const val = S.xf({ border: 'thin', v: 'top' });
      for (const row of fieldRows(b.items, b.cols === 1 ? 1 : 2)) {
        const slots = row.length === 1 ? [[0, N - 1]] : [[0, half - 1], [half, N - 1]];
        const rowNo = r + 1;
        const cells = [];
        let maxH = 20;
        row.forEach((x, k) => {
          const [a, z] = slots[k];
          cells.push({ c: a, s: lbl, str: x.item.label });
          cells.push({ c: a + 1, s: val, ...(String(x.item.value || '') ? { str: String(x.item.value) } : {}) });
          for (let c = a + 2; c <= z; c++) cells.push({ c, s: val });
          if (z > a + 1) merges.push(`${colLetter(a + 1)}${rowNo}:${colLetter(z)}${rowNo}`);
          maxH = Math.max(maxH, x.item.tall ? 60 : 20, heightFor(x.item.value, widths.slice(a + 1, z + 1).reduce((s2, w) => s2 + w, 0) * 1.2));
        });
        addRow(cells, maxH);
      }
    } else if (b.kind === 'bullets') {
      (b.items || []).forEach((t, i) => {
        if (!String(t || '').trim()) return;
        const text = `${b.leads ? b.leads[i] + ' ' : b.ordered ? `${i + 1}. ` : '• '}${t}`;
        const st = S.xf({ font: { bold: false }, v: 'top' });
        const row = addRow(Array.from({ length: N }, (_, c) => c === 0 ? { c, s: st, str: text } : { c, s: st }), heightFor(text, totalWidth * 1.15));
        mergeAll(row);
      });
    } else if (b.kind === 'table') {
      addRow([]);
      const cols = b.columns;
      const headStyle = S.xf({ font: { bold: true, color: 'FFFFFF', size: cols.length > 9 ? 10 : 11 }, fill: C.navy, border: 'thin', h: 'center' });
      const longest = cols.reduce((m, c) => c.label.length > m.length ? c.label : m, '');
      const headRow = addRow(cols.map((c, i) => ({ c: i, s: headStyle, str: c.label })), Math.max(22, heightFor(longest, 12)));
      if (printTitleRow === null) printTitleRow = headRow;
      // ترقيم صفوف Excel أولاً لتعمل مراجع المعادلات
      const ids = {};
      b.rows.forEach((row, i) => { if (row.id) ids[row.id] = r + 1 + i; });
      b.rows.forEach((row) => {
        const rowNo = r + 1;
        const X = {
          c: (ci, id) => `${colLetter(ci)}${id === undefined ? rowNo : ids[id]}`,
          range: (ci, fromId, toId) => `${colLetter(ci)}${ids[fromId]}:${colLetter(ci)}${ids[toId]}`
        };
        const fill = row.type === 'section' ? C.navyTint : row.type === 'subtotal' ? C.sub : row.type === 'total' ? C.grand : row.stripe ? C.zebra : undefined;
        const bord = row.type === 'total' && row.id === 'grand' ? 'grand' : 'thin';
        const cells = [];
        let ci = 0;
        let maxH = 18;
        for (const cell of row.cells) {
          const span = cell.span || 1;
          const col = cols[ci] || {};
          const isNum = typeof cell.v === 'number';
          const money = cell.money ?? col.money;
          const strong = row.type === 'data' && col.strong;
          const bold = row.type !== 'data' || strong;
          const color = row.type === 'section' || strong ? C.navy : undefined;
          const hAlign = row.type === 'section' ? 'right' : (isNum || col.num || col.center) ? 'center' : 'right';
          const s = S.xf({ font: { bold, color }, fill, border: bord, numFmt: isNum && money ? 4 : 0, h: hAlign });
          const out = { c: ci, s };
          if (cell.f) { out.f = cell.f(X); if (isNum) out.v = cell.v; else out.strV = cell.v; }
          else if (isNum) out.v = cell.v;
          else if (cell.v !== null && cell.v !== undefined && cell.v !== '') out.str = String(cell.v);
          cells.push(out);
          if (span > 1) {
            merges.push(`${colLetter(ci)}${rowNo}:${colLetter(ci + span - 1)}${rowNo}`);
            for (let k = 1; k < span; k++) cells.push({ c: ci + k, s });
          }
          if (out.str) maxH = Math.max(maxH, heightFor(out.str, widths.slice(ci, ci + span).reduce((x, y) => x + y, 0) * 1.25));
          ci += span;
        }
        while (ci < cols.length) { cells.push({ c: ci, s: S.xf({ fill, border: bord }) }); ci++; }
        addRow(cells, maxH > 18 ? maxH : 20);
      });
    }
  }

  const signs = (model.signatures || []).filter(s => s.label);
  if (signs.length) {
    addRow([]); addRow([]);
    const step = N / signs.length;
    const pos = signs.map((_, i) => Math.min(N - 1, Math.floor(i * step)));
    const lbl = S.xf({ font: { bold: true, color: C.navy }, h: 'center' });
    const lr = addRow(signs.map((s, i) => ({ c: pos[i], s: lbl, str: s.label })), 20);
    addRow([], 30);
    const dots = addRow(signs.map((s, i) => ({ c: pos[i], s: S.xf({ font: { color: C.light }, h: 'center' }), str: '..............................' })));
    const nr = addRow(signs.map((s, i) => ({ c: pos[i], s: S.xf({ h: 'center' }), str: s.name || '' })));
    signs.forEach((_, i) => {
      const end = i === signs.length - 1 ? N - 1 : pos[i + 1] - 1;
      if (end > pos[i]) [lr, dots, nr].forEach(x => merges.push(`${colLetter(pos[i])}${x}:${colLetter(end)}${x}`));
    });
  }

  const sheetRows = rows.map(row => {
    const cells = row.cells.sort((a, b) => a.c - b.c).map(c => {
      const ref = `${colLetter(c.c)}${row.r}`;
      if (c.f) {
        if (c.v !== undefined) return `<c r="${ref}" s="${c.s}"><f>${xml(c.f)}</f><v>${c.v}</v></c>`;
        return `<c r="${ref}" s="${c.s}" t="str"><f>${xml(c.f)}</f><v>${xml(c.strV ?? '')}</v></c>`;
      }
      if (c.v !== undefined) return `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>`;
      if (c.str !== undefined) return `<c r="${ref}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${xml(c.str)}</t></is></c>`;
      return `<c r="${ref}" s="${c.s}"/>`;
    }).join('');
    return `<row r="${row.r}"${row.height ? ` ht="${row.height}" customHeight="1"` : ''}>${cells}</row>`;
  }).join('');

  const name = sheetName(model.sheetName || model.title);
  // نص الجمعية يميناً ورقم الصفحة يساراً (فصلهما يمنع تداخل اتجاه الكتابة)
  const footerText = `&R&"Arial"&8${String(model.footer || '').replace(/&/g, '&&')}&L&"Arial"&8صفحة &P من &N`;
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView rightToLeft="1" showGridLines="0" workbookViewId="0" zoomScale="100"/></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.45" bottom="0.6" header="0.25" footer="0.3"/><pageSetup paperSize="9" orientation="${land ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>${xml(footerText)}</oddFooter></headerFooter>${logo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;

  // الشعار أعلى يسار الورقة (آخر عمود في الورقة العربية)
  const emu = 64 * 9525;
  const drawing = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>${N - 1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${emu}" cy="${emu}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu}" cy="${emu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;

  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${logo ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', coreProps(model.title)],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${xml(name)}" sheetId="1" r:id="rId1"/></sheets>${printTitleRow ? `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${xml(name.replace(/'/g, "''"))}'!$${printTitleRow}:$${printTitleRow}</definedName></definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', S.toXml()],
    ['xl/worksheets/sheet1.xml', sheet]
  ];
  if (logo) {
    files.push(
      ['xl/worksheets/_rels/sheet1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`],
      ['xl/drawings/drawing1.xml', drawing],
      ['xl/drawings/_rels/drawing1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/></Relationships>`],
      ['xl/media/logo.png', logo]
    );
  }
  return zip(files);
}
