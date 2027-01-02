/* =========================================================
   مولّد ملفات Excel المالية: ورقة أو أكثر من نموذج واحد
   الإجماليات معادلات حقيقية ومعها قيمها، والورقة جاهزة للطباعة
   ========================================================= */
import { zip, xml, colLetter, sheetName, styleRegistry } from '../ooxml.js';
import { ORG, THEMES } from '../docutil.js';

const FMT = {
  money: '#,##0.00;[Red]\\(#,##0.00\\);"-"', int: '#,##0;[Red]\\-#,##0;"-"', pct: '0.0%', date: 'yyyy/mm/dd', text: '@'
};
const FMT_ID = Object.fromEntries(Object.keys(FMT).map((k, i) => [k, 164 + i]));
const DAY0 = Date.UTC(1899, 11, 30);
const serial = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? (Date.UTC(...iso.split('-').map((x, i) => i === 1 ? x - 1 : +x)) - DAY0) / 86400e3 : null;
const W = { money: 15, int: 9, pct: 10, date: 12, code: 8, text: 18 };
const NUMERIC = new Set(['money', 'int', 'pct']);

/**
 * نموذج الورقة:
 * { name, title, subtitle, meta: [[عنوان، قيمة]], params: [{ id, label, v, type }], kpis: [{ label, v, f, type }],
 *   tables: [{ id, title, columns: [{ key, label, type, width, total, f, bar }], rows, sections, totalLabel, footer: [{ id, label, cells: { key: { v, f, type } }, strong }], filter }],
 *   letter: نص خطاب يسبق الجداول، notes, words, signatures, portrait, onePage, freezeCols }
 * f: دالة تستقبل X (مراجع الخلايا) وترجع نص المعادلة.
 */
export function buildWorkbook({ title, sheets, footer = '', theme = 'navy', creator }, { logo } = {}) {
  const C = THEMES[theme] || THEMES.navy;
  const S = styleRegistry({ palette: C, numFmts: Object.entries(FMT).map(([k, code]) => [FMT_ID[k], code]) });
  const names = new Set();
  const uniqueName = (n) => { let x = sheetName(n), i = 2; while (names.has(x.toLowerCase())) x = `${sheetName(n).slice(0, 28)} ${i++}`; names.add(x.toLowerCase()); return x; };
  const parts = sheets.map((s, i) => Object.assign(sheetXml(s, S, C, logo, footer, i === 0), { name: uniqueName(s.name || s.title) }));
  const n = parts.length;
  const defined = parts.map((p, i) => {
    const q = `'${p.name.replace(/'/g, "''")}'`;
    return (p.titleRow ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${xml(q)}!$${p.titleRow}:$${p.titleRow}</definedName>` : '')
      + (p.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xml(q)}!${p.filter.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>` : '');
  }).join('');
  const NS = 'http://schemas.openxmlformats.org';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="${NS}/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
  const files = [
    ['[Content_Types].xml', `${head}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${parts.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${logo ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : ''}`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="${NS}/package/2006/relationships">${rel('rId1', 'officeDocument', 'xl/workbook.xml')}<Relationship Id="rId2" Type="${NS}/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `${head}<cp:coreProperties xmlns:cp="${NS}/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title || sheets[0].title || '')}</dc:title><dc:creator>${xml(creator || ORG.org)}</dc:creator></cp:coreProperties>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${parts.map((p, i) => `<sheet name="${xml(p.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${defined ? `<definedNames>${defined}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${NS}/package/2006/relationships">${parts.map((_, i) => rel(`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`)).join('')}${rel(`rId${n + 1}`, 'styles', 'styles.xml')}</Relationships>`],
    ['xl/styles.xml', S.toXml()],
    ...parts.map((p, i) => [`xl/worksheets/sheet${i + 1}.xml`, p.xml])
  ];
  parts.forEach((p, i) => { if (logo || p.links.length) files.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, `${head}<Relationships xmlns="${NS}/package/2006/relationships">${logo ? rel('rId1', 'drawing', `../drawings/drawing${i + 1}.xml`) : ''}${p.links.map(k => rel(`rId${k.rid}`, 'hyperlink', xml(k.to)).replace('/>', ' TargetMode="External"/>')).join('')}</Relationships>`]); });
  if (logo) {
    parts.forEach((p, i) => files.push(
      [`xl/drawings/drawing${i + 1}.xml`, drawingXml(p.cols, head, NS)],
      [`xl/drawings/_rels/drawing${i + 1}.xml.rels`, `${head}<Relationships xmlns="${NS}/package/2006/relationships">${rel('rId1', 'image', '../media/logo.png')}</Relationships>`]
    ));
    files.push(['xl/media/logo.png', logo]);
  }
  return zip(files);
}

function drawingXml(N, head, NS) {
  const emu = 62 * 9525;
  return `${head}<xdr:wsDr xmlns:xdr="${NS}/drawingml/2006/spreadsheetDrawing" xmlns:a="${NS}/drawingml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>${N - 1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>19050</xdr:rowOff></xdr:from><xdr:ext cx="${emu}" cy="${emu}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu}" cy="${emu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
}

function sheetXml(m, S, C, logo, footer, active) {
  const tables = m.tables || [];
  // العمود قد يمتد على أكثر من عمود في الورقة (span) حتى لا يغير جدول ثانوي عرض أعمدة الجدول الأول
  const spanOf = (c) => c.span || 1;
  tables.forEach(t => { t.at = []; t.columns.reduce((at, c) => { t.at.push(at); return at + spanOf(c); }, 0); t.width = t.columns.reduce((s, c) => s + spanOf(c), 0); });
  const N = Math.max(3, m.minCols || 0, ...tables.map(t => t.width));
  const L = (i) => colLetter(i);
  /* ---- عرض الأعمدة ---- */
  const len = (v, type) => type === 'money' ? 12 : String(v ?? '').length;
  const widths = Array(N).fill(0);
  tables.forEach(t => t.columns.forEach((c, k) => {
    if (spanOf(c) > 1) return;
    const i = t.at[k];
    const all = (t.sections ? t.sections.flatMap(s => s.rows) : t.rows || []);
    const longest = all.reduce((x, r) => Math.max(x, len(r[c.key], c.type)), 0);
    const auto = NUMERIC.has(c.type) || c.type === 'date' ? W[c.type] : Math.min(46, Math.max(W[c.type] || W.text, longest * 1.05 + 2));
    widths[i] = Math.max(widths[i], c.width || auto);
  }));
  for (let i = 0; i < N; i++) if (!widths[i]) widths[i] = 14;
  // الأوراق ضيقة الجداول تُوسّع حتى لا تبدو مقصوصة في منتصف الصفحة
  const target = m.portrait === false ? 0 : 88, total0 = widths.reduce((a, b) => a + b, 0);
  if (total0 < target) { const wide = widths.map((w, i) => ({ w, i })).filter(x => x.w >= 14); const add = (target - total0) / (wide.length || N); (wide.length ? wide : widths.map((w, i) => ({ i }))).forEach(x => { widths[x.i] += add; }); }
  const totalW = widths.reduce((a, b) => a + b, 0);

  /** تقسيم عرض الورقة إلى k أجزاء متقاربة العرض */
  const split = (k) => {
    const out = [];
    let from = 0, acc = 0;
    for (let i = 0; i < k; i++) {
      let to = from, goal = totalW * (i + 1) / k;
      acc += widths[from];
      while (to < N - (k - i) && Math.abs(acc + widths[to + 1] - goal) < Math.abs(acc - goal)) acc += widths[++to];
      if (i === k - 1) to = N - 1;
      out.push([from, to]);
      from = to + 1;
    }
    return out;
  };
  const rows = [], merges = [], cf = [];
  let r = 0, titleRow = null, freezeRow = null, filter = null;
  const add = (cells, ht) => { r++; rows.push({ r, ht, cells }); return r; };
  const merge = (a, b, row, row2 = row) => { if (b > a || row2 > row) merges.push(`${L(a)}${row}:${L(b)}${row2}`); };
  const span = (a, b, style, cell) => Array.from({ length: b - a + 1 }, (_, k) => Object.assign({ c: a + k, s: style }, k === 0 ? cell : null));
  const lines = (text, width) => String(text || '').split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / Math.max(6, width * 1.05))), 0);
  const pos = { params: {}, tables: {} };
  const xf = (o) => S.xf(Object.assign({}, o, { numFmt: o.type ? FMT_ID[o.type] || 0 : 0 }));

  /* ---- الترويسة ---- */
  const last = N - 1;
  const headTo = Math.max(1, last - 1);
  [[ORG.org, { bold: true, size: 15, color: C.accent }, 23], [ORG.reg, { size: 9, color: '64748B' }, 14], [ORG.ministry, { size: 9, color: '64748B' }, 14]].forEach(([t, font, h]) => {
    merge(0, headTo, add([{ c: 0, s: xf({ font, wrap: false }), v: t }], h));
  });
  add(span(0, last, xf({ border: 'rule' }), {}), 6);
  merge(0, last, add(span(0, last, xf({ font: { bold: true, size: 16, color: C.primary }, h: 'center' }), { v: m.title }), 28));
  if (m.subtitle) merge(0, last, add(span(0, last, xf({ font: { bold: true, size: 11, color: '475569' }, h: 'center' }), { v: m.subtitle }), 18 * lines(m.subtitle, totalW)));

  /* ---- صندوق الملخص ---- */
  if (m.kpis && m.kpis.length) {
    add([], 6);
    const k = Math.min(m.kpis.length, N);
    const slots = split(k).map(([a, b], i) => [a, b, m.kpis[i]]);
    const top = r + 1;
    add(slots.flatMap(([a, b, x]) => span(a, b, xf({ font: { size: 9, bold: true, color: '64748B' }, fill: C.box, border: 'boxTop', h: 'center' }), { v: x.label })), 17);
    add(slots.flatMap(([a, b, x]) => span(a, b, xf({ font: { size: 14, bold: true, color: x.v < 0 ? 'B91C1C' : C.primary }, fill: C.box, border: 'boxBottom', h: 'center', type: x.type || 'money', wrap: false }), { v: x.v, f: x.f })), 25);
    slots.forEach(([a, b]) => { merge(a, b, top); merge(a, b, top + 1); });
  }
  /* ---- بيانات ونسب تشير إليها المعادلات ---- */
  const info = [...(m.meta || []).filter(([, v]) => String(v ?? '') !== '').map(([label, v]) => ({ label, v })), ...(m.params || [])];
  if (info.length) {
    add([], 6);
    let lt = 0, lw = widths[0];
    while (lw < 24 && lt < N - 2) lw += widths[++lt];
    const vc = lt + 1, ve = Math.max(vc, headTo);
    info.forEach(p => {
      const rowNo = r + 1;
      if (p.id) pos.params[p.id] = `$${L(vc)}$${rowNo}`;
      const vs = xf({ border: 'thin', type: p.type, h: 'right', font: p.id ? { bold: true, color: '0000FF' } : {}, fill: p.id ? 'FFFBE6' : undefined });
      add([...span(0, lt, xf({ font: { bold: true, color: C.primary }, fill: C.tint, border: 'thin' }), { v: p.label }), ...span(vc, p.id ? vc : ve, vs, { v: p.v })], Math.max(18, 15 * lines(p.v, totalW - lw)));
      merge(0, lt, rowNo);
      if (!p.id) merge(vc, ve, rowNo);
    });
  }

  /* ---- نص الخطاب: كل فقرة في صف ---- */
  if (m.letter) {
    add([], 8);
    m.letter.split('\n').filter(x => x.trim()).forEach((t, i) => merge(0, last, add(span(0, last, xf({ font: { size: 12, bold: i === 0 }, h: 'right' }), { v: `${t.trim()}\u200f` }), 19 * lines(t, totalW * 0.85) + 4)));
  }

  /* ---- الجداول ---- */
  for (const t of tables) {
    add([], 8);
    if (t.title) merge(0, last, add(span(0, last, xf({ font: { bold: true, size: 12, color: C.primary } }), { v: t.title }), 20));
    const cols = t.columns, at = t.at, W2 = t.width, T = pos.tables[t.id || 'main'] = { cols: Object.fromEntries(cols.map((c, i) => [c.key, at[i]])), foot: {}, subs: [] };
    const wide = cols.map((c, i) => [at[i], at[i] + spanOf(c) - 1]).filter(([a, b]) => b > a);
    const cw = cols.map((c, i) => widths.slice(at[i], at[i] + spanOf(c)).reduce((a, b) => a + b, 0));
    const mergeWide = (from = 0) => wide.forEach(([a, b]) => { if (a >= from) merge(a, b, r); });
    const spread = (cell, i) => span(at[i], at[i] + spanOf(cols[i]) - 1, cell.s, { v: cell.v, f: cell.f, link: cell.link });
    const hs = xf({ font: { bold: true, color: 'FFFFFF', size: cols.length > 9 ? 10 : 11 }, fill: C.primary, border: 'thin', h: 'center' });
    const headRow = add(cols.flatMap((c, i) => spread({ s: hs, v: c.label }, i)), Math.max(24, 15 * Math.max(...cols.map((c, i) => lines(c.label, cw[i])))));
    mergeWide();
    if (titleRow === null) { titleRow = headRow; if (!m.noFreeze && !m.letter) freezeRow = headRow; }
    const cellOf = (c, i, row, style) => {
      let v = row[c.key], type = c.type;
      if (type === 'date') { const n = serial(v); if (n === null) type = undefined; else v = n; }
      if (type === 'code') { type = 'text'; v = v === undefined || v === null ? '' : String(v); }
      const num = NUMERIC.has(type), link = row._links && v !== '' && v !== undefined ? row._links[c.key] : undefined;
      return { link, c: i, s: xf(Object.assign({ border: 'thin', type, h: num || type === 'date' || c.center ? 'center' : 'right', font: link ? { underline: true, color: '0563C1' } : { bold: c.strong, color: c.strong ? C.primary : undefined } }, style)), v: v === null ? undefined : v, f: c.f && ((X) => c.f(X, row)) };
    };
    const body = (list) => {
      const a = r + 1;
      list.forEach((row, k) => { add(cols.flatMap((c, i) => spread(cellOf(c, i, row, { fill: k % 2 ? C.zebra : undefined }), i)), Math.max(18, 15 * Math.max(...cols.map((c, i) => NUMERIC.has(c.type) ? 1 : lines(row[c.key], cw[i]))) + 3)); mergeWide(); });
      if (!list.length) merge(0, W2 - 1, add(span(0, W2 - 1, xf({ border: 'thin', h: 'center', font: { color: '94A3B8' } }), { v: 'لا توجد بيانات' }), 20));
      return [a, r];
    };
    const firstTotal = cols.findIndex(c => c.total);
    const labelTo = firstTotal > 0 ? firstTotal - 1 : 0, labelEnd = at[labelTo] + spanOf(cols[labelTo]) - 1;
    const totalCells = (label, values, formula, style) => [
      ...span(0, labelEnd, xf(Object.assign({ border: 'thin', h: 'center' }, style)), { v: label }),
      ...cols.slice(labelTo + 1).flatMap((c, k) => { const i = labelTo + 1 + k; const has = c.total; return spread({ s: xf(Object.assign({ border: 'thin', h: 'center', type: has ? c.type : undefined }, style)), v: has ? values(c) : undefined, f: has ? (X) => formula(c, at[i], X) : undefined }, i); })
    ];
    const sumOf = (list, c) => Math.round(list.reduce((s, x) => s + (+x[c.key] || 0), 0) * 100) / 100;
    if (t.sections) {
      t.sections.forEach(sec => {
        merge(0, W2 - 1, add(span(0, W2 - 1, xf({ font: { bold: true, color: C.primary }, fill: C.tint, border: 'thin' }), { v: sec.title }), 20));
        const [a, b] = body(sec.rows);
        T.subs.push(add(totalCells(`إجمالي ${sec.title}`, c => sumOf(sec.rows, c), (c, i) => `SUM(${L(i)}${a}:${L(i)}${b})`, { font: { bold: true }, fill: C.sub }), 20));
        merge(0, labelEnd, r); mergeWide(labelEnd + 1);
      });
    } else [T.first, T.last] = body(t.rows || []);
    const allRows = t.sections ? t.sections.flatMap(s => s.rows) : t.rows || [];
    if (t.filter && !t.sections && allRows.length > 1) filter = `A${headRow}:${L(W2 - 1)}${T.last}`;
    if (firstTotal >= 0 && t.totalLabel !== false) {
      T.total = add(totalCells(t.totalLabel || 'الإجمالي', c => c.totalV !== undefined ? c.totalV : sumOf(allRows, c), (c, i, X) => c.totalF ? c.totalF(X) : t.sections ? (T.subs.length ? T.subs.map(x => `${L(i)}${x}`).join('+') : '0') : `SUM(${L(i)}${T.first}:${L(i)}${T.last})`, { font: { bold: true, size: 12 }, fill: C.grand, border: 'grand' }), 22);
      merge(0, labelEnd, T.total); mergeWide(labelEnd + 1);
    }
    (t.footer || []).forEach(ft => {
      const row = T.foot[ft.id] = r + 1;
      const st = { font: { bold: true, size: ft.strong ? 12 : 11 }, fill: ft.strong ? C.grand : C.sub, border: 'thin' };
      const to = labelTo;
      add([...span(0, labelEnd, xf(Object.assign({}, st, { h: 'center' })), { v: ft.label }), ...cols.slice(to + 1).flatMap((c, k) => {
        const x = (ft.cells || {})[c.key];
        return spread({ s: xf(Object.assign({}, st, { h: 'center', type: x ? x.type || c.type : undefined })), v: x && x.v, f: x && x.f }, to + 1 + k);
      })], 21);
      merge(0, labelEnd, row); mergeWide(labelEnd + 1);
    });
    cols.forEach((c, i) => {
      if (!c.bar || t.sections || !allRows.length) return;
      const ref = `${L(at[i])}${T.first}:${L(at[i])}${T.last}`;
      cf.push(`<conditionalFormatting sqref="${ref}"><cfRule type="cellIs" dxfId="0" priority="${cf.length * 2 + 1}" operator="greaterThan"><formula>1</formula></cfRule><cfRule type="dataBar" priority="${cf.length * 2 + 2}"><dataBar><cfvo type="num" val="0"/><cfvo type="num" val="1"/><color rgb="FF9DB8D9"/></dataBar></cfRule></conditionalFormatting>`);
    });
  }

  /* ---- المبلغ كتابةً والملاحظات والتوقيعات ---- */
  if (m.words) { add([], 8); merge(0, last, add(span(0, last, xf({ font: { bold: true, color: C.primary }, fill: C.box, border: 'thin' }), { v: m.words }), 20 * lines(m.words, totalW))); }
  (m.notes || []).filter(Boolean).forEach((t, i) => { if (!i) add([], 6); merge(0, last, add(span(0, last, xf({ font: { size: 9, color: '64748B' }, v: 'top' }), { v: t }), 13 * lines(t, totalW * 1.15) + 3)); });
  const signs = (m.signatures || []).filter(s => s.label);
  if (signs.length) {
    add([], 14);
    const k = Math.min(signs.length, N), at = split(k).map(([a, b], i) => [a, b, signs[i]]);
    [[(s) => s.label, { bold: true, color: C.primary }, 18], [() => '', {}, 26], [() => '..............................', { color: '94A3B8' }, 14], [(s) => s.name || '', {}, 18]].forEach(([fn, font, h]) => {
      const row = add(at.flatMap(([a, b, s]) => span(a, b, xf({ font, h: 'center' }), { v: fn(s) })), h);
      at.forEach(([a, b]) => merge(a, b, row));
    });
  }

  /* ---- كتابة الخلايا بعد معرفة أماكنها ---- */
  const X = (rowNo, self) => {
    const table = (id) => {
      const T = pos.tables[id];
      const col = (key) => L(T.cols[key]);
      return { c: (key) => `${col(key)}${rowNo}`, col: (key) => `${col(key)}${T.first}:${col(key)}${T.last}`, total: (key) => `${col(key)}${T.total}`, foot: (fid, key) => `${col(key)}${T.foot[fid]}`, row: (i, key) => `${col(key)}${T.first + i}` };
    };
    return Object.assign({ t: table, param: (id) => pos.params[id], prev: (key, id) => `${L(pos.tables[id].cols[key])}${rowNo - 1}`, rowNo, self }, pos.tables.main ? table('main') : {});
  };
  const cellXml = (c, rowNo) => {
    const ref = `${L(c.c)}${rowNo}`, formula = c.f && c.f(X(rowNo, ref));
    if (formula) return typeof c.v === 'number' ? `<c r="${ref}" s="${c.s}"><f>${xml(formula)}</f><v>${c.v}</v></c>` : `<c r="${ref}" s="${c.s}" t="str"><f>${xml(formula)}</f><v>${xml(String(c.v ?? ''))}</v></c>`;
    if (typeof c.v === 'number') return `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>`;
    if (c.v !== undefined && c.v !== '') return `<c r="${ref}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${xml(String(c.v))}</t></is></c>`;
    return `<c r="${ref}" s="${c.s}"/>`;
  };
  // روابط المستندات: خارجية (Google Drive) أو لورقة أخرى في الملف (#'الورقة'!A1)
  const links = rows.flatMap(x => x.cells.filter(c => c.link).map(c => ({ ref: `${L(c.c)}${x.r}`, to: c.link })));
  let ext = 1;
  const linkXml = links.length ? `<hyperlinks>${links.map(k => k.to[0] === '#' ? `<hyperlink ref="${k.ref}" location="${xml(k.to.slice(1))}" display=""/>` : `<hyperlink ref="${k.ref}" r:id="rId${k.rid = ++ext}"/>`).join('')}</hyperlinks>` : '';
  const data = rows.map(x => `<row r="${x.r}"${x.ht ? ` ht="${Math.min(400, x.ht)}" customHeight="1"` : ''}>${x.cells.sort((a, b) => a.c - b.c).map(c => cellXml(c, x.r)).join('')}</row>`).join('');
  // التجميد: صف عناوين الجدول الأول، ومعه عمود البند في الجداول العريضة
  const fc = m.freezeCols || 0;
  const pane = freezeRow && freezeRow <= 16 ? `<pane${fc ? ` xSplit="${fc}"` : ''} ySplit="${freezeRow}" topLeftCell="${L(fc)}${freezeRow + 1}" activePane="${fc ? 'bottomRight' : 'bottomLeft'}" state="frozen"/>` : '';
  const land = m.portrait === false;
  const foot = `&R&"Arial"&8${String(footer).replace(/&/g, '&&')}&L&"Arial"&8صفحة &P من &N`;
  return {
    cols: N, titleRow, filter, links: links.filter(k => k.rid),
    xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><tabColor rgb="FF${m.tab || C.primary}"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView rightToLeft="1" showGridLines="0"${active ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData>${filter ? `<autoFilter ref="${filter}"/>` : ''}${merges.length ? `<mergeCells count="${merges.length}">${merges.map(x => `<mergeCell ref="${x}"/>`).join('')}</mergeCells>` : ''}${cf.join('')}${linkXml}<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.45" bottom="0.6" header="0.25" footer="0.3"/><pageSetup paperSize="9" orientation="${land ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="${m.onePage ? 1 : 0}"/><headerFooter><oddFooter>${xml(foot)}</oddFooter></headerFooter>${logo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`
  };
}
