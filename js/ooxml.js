/* =========================================================
   كتابة ملفات Word (.docx) و Excel (.xlsx) حقيقية بدون أي مكتبة خارجية
   (تعمل بدون إنترنت). المدخل "نموذج مستند" موحد:
   {
     orientation: 'landscape' | 'portrait',
     header: { org, reg },               // اسم الجمعية ورقم الإشهار
     title, subtitle,
     blocks: [
       { kind: 'meta', items: [[label, value], ...] },
       { kind: 'para', text, bold? },
       { kind: 'heading', text },
       { kind: 'table', columns: [{ label, width, num?, money? }],
         rows: [{ type: 'data'|'section'|'subtotal'|'total', id?, cells: [{ v, f?, span?, num?, money? }] }] }
     ],
     signatures: [{ label, name }]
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
  // تاريخ ثابت (1/1/2024) — لا يؤثر على المحتوى
  const dosTime = 0, dosDate = ((2024 - 1980) << 9) | (1 << 5) | 1;
  for (const [name, content] of files) {
    const data = typeof content === 'string' ? enc.encode(content) : content;
    const nameBytes = enc.encode(name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true);      // stored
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

/* =========================================================
   Word (.docx)
   ========================================================= */

const FONT = 'Arial';
const rPr = ({ bold, size = 22, color, underline } = {}) =>
  `<w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/>${bold ? '<w:b/><w:bCs/>' : ''}${underline ? '<w:u w:val="single"/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:rtl/></w:rPr>`;

function runs(text, opts) {
  return String(text == null ? '' : text).split('\n')
    .map((line, i) => `${i ? '<w:r><w:br/></w:r>' : ''}<w:r>${rPr(opts)}<w:t xml:space="preserve">${xml(line)}</w:t></w:r>`).join('');
}

function para(text, { align = 'right', bold, size, color, after = 80, before = 0, underline, keepNext } = {}) {
  // في الفقرات العربية (bidi) يعكس Word معنى left/right: "left" = بداية السطر = اليمين
  const jc = align === 'center' ? 'center' : align === 'left' ? 'right' : align === 'both' ? 'both' : 'left';
  return `<w:p><w:pPr>${keepNext ? '<w:keepNext/>' : ''}<w:bidi/><w:spacing w:before="${before}" w:after="${after}"/><w:jc w:val="${jc}"/>${rPr({ bold, size, color, underline })}</w:pPr>${runs(text, { bold, size, color, underline })}</w:p>`;
}

const NO_BORDERS = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
const BORDERS = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="6" w:space="0" w:color="64748B"/>`).join('') + '</w:tblBorders>';

function tableXml(widths, rows, { borders = true, headerRows = 0 } = {}) {
  const total = widths.reduce((s, w) => s + w, 0);
  const grid = widths.map(w => `<w:gridCol w:w="${Math.round(w)}"/>`).join('');
  const body = rows.map((r, ri) => {
    let ci = 0;
    const cells = r.cells.map(c => {
      const span = c.span || 1;
      const w = widths.slice(ci, ci + span).reduce((s, x) => s + x, 0);
      ci += span;
      const shade = c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>` : '';
      return `<w:tc><w:tcPr><w:tcW w:w="${Math.round(w)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${shade}<w:vAlign w:val="center"/></w:tcPr>${c.xml || para(c.text, { align: c.align, bold: c.bold, size: c.size || 20, after: 0 })}</w:tc>`;
    }).join('');
    const trPr = `<w:trPr><w:cantSplit/>${ri < headerRows ? '<w:tblHeader/>' : ''}</w:trPr>`;
    return `<w:tr>${trPr}${cells}</w:tr>`;
  }).join('');
  return `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="${Math.round(total)}" w:type="dxa"/><w:jc w:val="center"/>${borders ? BORDERS : NO_BORDERS}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
}

function imageXml(rid, cx, cy) {
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="logo"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

/** model → Uint8Array (docx). logo: Uint8Array (PNG) اختياري */
export function buildDocx(model, { logo } = {}) {
  const land = model.orientation !== 'portrait';
  const pageW = land ? 16838 : 11906, pageH = land ? 11906 : 16838;
  const margin = 720;
  const usable = pageW - margin * 2;
  const out = [];

  // الترويسة: اسم الجمعية يميناً والشعار يساراً
  const h = model.header || {};
  const logoCell = logo ? `<w:p><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr>${imageXml('rIdLogo', 777240, 777240)}</w:p>` : para('');
  out.push(tableXml([usable * 0.6, usable * 0.4], [{
    cells: [
      { xml: para(h.org || '', { bold: true, size: 28, after: 0, color: '1E3A8A' }) + para(h.reg || '', { size: 20, after: 0, color: '475569' }) },
      { xml: logoCell }
    ]
  }], { borders: false }));

  if (model.title) out.push(para(model.title, { align: 'center', bold: true, size: 30, before: 120, after: 60 }));
  if (model.subtitle) out.push(para(model.subtitle, { align: 'center', bold: true, size: 24, after: 160, color: '334155' }));

  for (const b of model.blocks || []) {
    if (b.kind === 'heading') out.push(para(b.text, { bold: true, size: 24, before: 160, after: 80, color: '1E3A8A', keepNext: true }));
    else if (b.kind === 'para') { if (String(b.text || '').trim()) out.push(para(b.text, { align: 'both', bold: b.bold, size: 22, after: 120 })); }
    else if (b.kind === 'meta') {
      const items = (b.items || []).filter(([, v]) => String(v ?? '').trim() !== '');
      if (!items.length) continue;
      const per = items.length > 2 ? 3 : items.length;
      const rows = [];
      for (let i = 0; i < items.length; i += per) {
        const slice = items.slice(i, i + per);
        while (slice.length < per) slice.push(null);
        rows.push({ cells: slice.map(it => ({ xml: it ? `<w:p><w:pPr><w:bidi/><w:spacing w:after="40"/></w:pPr><w:r>${rPr({ bold: true, size: 22 })}<w:t xml:space="preserve">${xml(it[0])}: </w:t></w:r><w:r>${rPr({ size: 22 })}<w:t xml:space="preserve">${xml(it[1])}</w:t></w:r></w:p>` : para('') })) });
      }
      out.push(tableXml(Array(per).fill(usable / per), rows, { borders: false }));
      out.push(para('', { after: 60 }));
    } else if (b.kind === 'table') {
      const cols = b.columns;
      const tw = cols.reduce((s, c) => s + (c.width || 1), 0);
      const widths = cols.map(c => usable * (c.width || 1) / tw);
      const head = { cells: cols.map(c => ({ text: c.label, bold: true, align: 'center', fill: 'DBE4F3', size: 20 })) };
      const rows = (b.rows || []).map(r => {
        const fill = r.type === 'section' ? 'EEF2FF' : (r.type === 'subtotal' || r.type === 'total') ? 'F1F5F9' : null;
        const bold = r.type !== 'data';
        let ci = 0;
        return {
          cells: r.cells.map(c => {
            const col = cols[ci] || {};
            ci += c.span || 1;
            const isNum = typeof c.v === 'number' || c.num || col.num;
            return { text: cellText(c, col), span: c.span, fill, bold: bold || c.bold, align: r.type === 'section' ? 'right' : isNum || col.center ? 'center' : 'right' };
          })
        };
      });
      out.push(tableXml(widths, [head, ...rows], { headerRows: 1 }));
      out.push(para('', { after: 60 }));
    }
  }

  const signs = (model.signatures || []).filter(s => s.label);
  if (signs.length) {
    out.push(para('', { after: 200 }));
    out.push(tableXml(Array(signs.length).fill(usable / signs.length), [
      { cells: signs.map(s => ({ xml: para(s.label, { align: 'center', bold: true, size: 22, after: 400 }) + para(s.name || '..........................', { align: 'center', size: 22, after: 0 }) })) }
    ], { borders: false }));
  }

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${out.join('')}<w:sectPr><w:pgSz w:w="${pageW}" w:h="${pageH}"${land ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="400" w:footer="400" w:gutter="0"/><w:bidi/></w:sectPr></w:body></w:document>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}" w:eastAsia="${FONT}"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="ar-EG" w:bidi="ar-EG"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:bidi/><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:bidi/></w:pPr><w:rPr><w:rtl/></w:rPr></w:style></w:styles>`;

  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', coreProps(model.title)],
    ['word/document.xml', document],
    ['word/styles.xml', styles],
    ['word/settings.xml', settings],
    ['word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>${logo ? '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/>' : ''}</Relationships>`]
  ];
  if (logo) files.push(['word/media/logo.png', logo]);
  return zip(files);
}

function coreProps(title) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(title || '')}</dc:title><dc:creator>جمعية مصر بكرة للتنمية</dc:creator></cp:coreProperties>`;
}

/* =========================================================
   Excel (.xlsx)
   ========================================================= */

// أنماط الخلايا (ترتيبها = رقم النمط s)
const ST = { normal: 0, org: 1, title: 2, subtitle: 3, head: 4, text: 5, num: 6, money: 7, section: 8, subText: 9, subNum: 10, subMoney: 11, meta: 12, para: 13, sign: 14, center: 15 };

function stylesXlsx() {
  const fonts = [
    '<font><sz val="11"/><name val="Arial"/><family val="2"/></font>',                 // 0
    '<font><b/><sz val="14"/><color rgb="FF1E3A8A"/><name val="Arial"/><family val="2"/></font>', // 1 org
    '<font><b/><sz val="16"/><name val="Arial"/><family val="2"/></font>',             // 2 title
    '<font><b/><sz val="12"/><color rgb="FF334155"/><name val="Arial"/><family val="2"/></font>', // 3 subtitle
    '<font><b/><sz val="11"/><name val="Arial"/><family val="2"/></font>'              // 4 bold
  ];
  const fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFDBE4F3"/><bgColor indexed="64"/></patternFill></fill>', // 2 head
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2FF"/><bgColor indexed="64"/></patternFill></fill>', // 3 section
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>'  // 4 subtotal
  ];
  const borders = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FF64748B"/></left><right style="thin"><color rgb="FF64748B"/></right><top style="thin"><color rgb="FF64748B"/></top><bottom style="thin"><color rgb="FF64748B"/></bottom><diagonal/></border>'
  ];
  const al = (h, wrap = true) => `<alignment horizontal="${h}" vertical="center"${wrap ? ' wrapText="1"' : ''} readingOrder="2"/>`;
  const xf = (font, fill, border, numFmt, align) =>
    `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${numFmt ? ' applyNumberFormat="1"' : ''} applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`;
  const xfs = [
    xf(0, 0, 0, 0, al('right', false)),   // normal
    xf(1, 0, 0, 0, al('right', false)),   // org
    xf(2, 0, 0, 0, al('center')),         // title
    xf(3, 0, 0, 0, al('center')),         // subtitle
    xf(4, 2, 1, 0, al('center')),         // head
    xf(0, 0, 1, 0, al('right')),          // text
    xf(0, 0, 1, 0, al('center')),         // num
    xf(0, 0, 1, 4, al('center')),         // money #,##0.00
    xf(4, 3, 1, 0, al('right')),          // section
    xf(4, 4, 1, 0, al('right')),          // subtotal text
    xf(4, 4, 1, 0, al('center')),         // subtotal num
    xf(4, 4, 1, 4, al('center')),         // subtotal money
    xf(0, 0, 0, 0, al('right')),          // meta
    xf(0, 0, 0, 0, `<alignment horizontal="justify" vertical="top" wrapText="1" readingOrder="2"/>`), // para
    xf(4, 0, 0, 0, al('center')),         // sign
    xf(0, 0, 1, 0, al('center'))          // center text
  ];
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

/** اسم ورقة صالح في Excel */
export function sheetName(s) {
  return (String(s || 'ورقة1').replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31)) || 'ورقة1';
}

/** model → Uint8Array (xlsx) — الأرقام المحسوبة تُكتب كمعادلات حقيقية مع قيمها */
export function buildXlsx(model) {
  const tables = (model.blocks || []).filter(b => b.kind === 'table');
  const N = Math.max(4, ...tables.map(t => t.columns.length));

  // عرض الأعمدة: من أوسع جدول في كل عمود (بالأحرف)
  const widths = Array(N).fill(5);
  for (const t of tables) {
    const tw = t.columns.reduce((s, c) => s + (c.width || 1), 0);
    const scale = Math.max(model.orientation === 'portrait' ? 95 : 150, t.columns.length * 12) / tw;
    t.columns.forEach((c, i) => { widths[i] = Math.max(widths[i], Math.min(60, Math.max(6, (c.width || 1) * scale))); });
  }
  const totalWidth = widths.reduce((s, w) => s + w, 0);

  const rows = [];      // [{ r, height, cells: [{ c, s, v?, f?, str? }] }]
  const merges = [];
  let r = 0;
  const addRow = (cells, height) => { r += 1; rows.push({ r, height, cells }); return r; };
  const mergeAll = (row) => merges.push(`A${row}:${colLetter(N - 1)}${row}`);
  // ارتفاع تقريبي لنص طويل ملفوف
  const heightFor = (text, chars) => {
    const lines = String(text || '').split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / Math.max(8, chars))), 0);
    return Math.min(400, Math.max(1, lines) * 15 + 4);
  };

  const h = model.header || {};
  if (h.org) addRow([{ c: 0, s: ST.org, str: h.org }]);
  if (h.reg) addRow([{ c: 0, s: ST.normal, str: h.reg }]);
  addRow([]);
  if (model.title) { const t = addRow([{ c: 0, s: ST.title, str: model.title }], 24); mergeAll(t); }
  if (model.subtitle) { const t = addRow([{ c: 0, s: ST.subtitle, str: model.subtitle }], 20); mergeAll(t); }

  for (const b of model.blocks || []) {
    if (b.kind === 'heading') { addRow([]); const t = addRow([{ c: 0, s: ST.subtitle, str: b.text }]); merges.push(`A${t}:${colLetter(N - 1)}${t}`); }
    else if (b.kind === 'para') {
      if (!String(b.text || '').trim()) continue;
      const t = addRow([{ c: 0, s: ST.para, str: b.text }], heightFor(b.text, totalWidth * 1.1));
      mergeAll(t);
    } else if (b.kind === 'meta') {
      const items = (b.items || []).filter(([, v]) => String(v ?? '').trim() !== '');
      for (const [label, value] of items) {
        const t = addRow([{ c: 0, s: ST.meta, str: `${label}: ${value}` }]);
        mergeAll(t);
      }
    } else if (b.kind === 'table') {
      addRow([]);
      const cols = b.columns;
      const headRow = addRow(cols.map((c, i) => ({ c: i, s: ST.head, str: c.label })), heightFor(cols.reduce((m, c) => c.label.length > m.length ? c.label : m, ''), 14));
      void headRow;
      // ترقيم صفوف Excel أولاً لتعمل مراجع المعادلات
      const ids = {};
      b.rows.forEach((row, i) => { if (row.id) ids[row.id] = r + 1 + i; });
      b.rows.forEach((row) => {
        const rowNo = r + 1;
        const X = {
          c: (ci, id) => `${colLetter(ci)}${id === undefined ? rowNo : ids[id]}`,
          range: (ci, fromId, toId) => `${colLetter(ci)}${ids[fromId]}:${colLetter(ci)}${ids[toId]}`
        };
        const cells = [];
        let ci = 0;
        let maxH = 18;
        for (const cell of row.cells) {
          const span = cell.span || 1;
          const col = cols[ci] || {};
          const sub = row.type === 'subtotal' || row.type === 'total';
          const isNum = typeof cell.v === 'number';
          const money = cell.money ?? col.money;
          let s;
          if (row.type === 'section') s = ST.section;
          else if (sub) s = isNum ? (money ? ST.subMoney : ST.subNum) : ST.subText;
          else s = isNum ? (money ? ST.money : ST.num) : (col.num || col.center ? ST.center : ST.text);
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
        // حدود باقي الأعمدة في الصف
        while (ci < cols.length) { cells.push({ c: ci, s: row.type === 'data' ? ST.text : ST.subText }); ci++; }
        addRow(cells, maxH > 18 ? maxH : undefined);
      });
    }
  }

  const signs = (model.signatures || []).filter(s => s.label);
  if (signs.length) {
    addRow([]); addRow([]);
    const step = N / signs.length;
    const pos = signs.map((_, i) => Math.min(N - 1, Math.floor(i * step)));
    const lr = addRow(signs.map((s, i) => ({ c: pos[i], s: ST.sign, str: s.label })));
    addRow([]);
    const nr = addRow(signs.map((s, i) => ({ c: pos[i], s: ST.sign, str: s.name || '..................' })));
    signs.forEach((_, i) => {
      const end = i === signs.length - 1 ? N - 1 : pos[i + 1] - 1;
      if (end > pos[i]) { merges.push(`${colLetter(pos[i])}${lr}:${colLetter(end)}${lr}`); merges.push(`${colLetter(pos[i])}${nr}:${colLetter(end)}${nr}`); }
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

  const land = model.orientation !== 'portrait';
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView rightToLeft="1" workbookViewId="0" zoomScale="100"/></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${land ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`;

  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', coreProps(model.title)],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${xml(sheetName(model.sheetName || model.title))}" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', stylesXlsx()],
    ['xl/worksheets/sheet1.xml', sheet]
  ];
  return zip(files);
}
