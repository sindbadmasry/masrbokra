/* تخصيص المستندات: الأعمدة، الشكل، الأقسام المضافة، الاستمارات، الشهادات، و«نماذجي» */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TEMPLATES, newDocument, templateById, documentModel, modelHTML, computeTable, columnsOf, orderedColumns, figureOf,
  footerLines, templateFromDoc, docFromTemplate, tableKeysOf, styleOf, isBlankRow, THEMES
} from '../js/doctemplates.js';
import { buildDocx, buildXlsx, fieldRows } from '../js/ooxml.js';

const dec = new TextDecoder();
/** قراءة ملف ZIP غير مضغوط */
function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = {};
  let p = 0;
  while (dv.getUint32(p, true) === 0x04034b50) {
    const size = dv.getUint32(p + 18, true), nlen = dv.getUint16(p + 26, true), xlen = dv.getUint16(p + 28, true);
    const name = dec.decode(bytes.slice(p + 30, p + 30 + nlen));
    out[name] = dec.decode(bytes.slice(p + 30 + nlen + xlen, p + 30 + nlen + xlen + size));
    p += 30 + nlen + xlen + size;
  }
  return out;
}

/** فحص بسيط لسلامة XML: كل وسم يُغلق بترتيبه الصحيح */
function assertWellFormed(xml, name) {
  const stack = [];
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  const body = xml.replace(/<\?xml[^>]*\?>/, '');
  let m;
  while ((m = re.exec(body))) {
    const [, close, tag, , self] = m;
    if (self) continue;
    if (close) {
      const open = stack.pop();
      assert.equal(open, tag, `${name}: الوسم </${tag}> لا يطابق <${open}>`);
    } else stack.push(tag);
  }
  assert.deepEqual(stack, [], `${name}: وسوم غير مغلقة`);
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)/i.test(body), `${name}: رمز & غير مهرّب`);
}

const ENV = {
  today: '2026-12-22', settings: { chairman: 'رئيس المجلس' },
  employees: [{ name: 'موظف', baseSalary: 1000, allowances: 200 }], programs: ['تعليم', 'فن']
};
const logo = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const docxOf = (d) => unzip(buildDocx(documentModel(d, ENV.settings), { logo }));
const xlsxOf = (d) => unzip(buildXlsx(documentModel(d, ENV.settings), { logo }));

/** مستند ممتلئ بكل أنواع التخصيص (لاختبار سلامة الملفات) */
function richDoc(type) {
  const d = newDocument(type, ENV);
  const t = templateById(type);
  d.style = { theme: 'maroon', font: 'lg', orientation: t.orientation === 'portrait' ? 'landscape' : 'portrait' };
  d.extraMeta = [{ label: 'المكان & القاعة', value: 'مقر الجمعية <الدور الأول>' }];
  d.extraBlocks = [
    { id: 'a1', kind: 'text', title: 'فقرة "إضافية"', text: 'سطر أول\nسطر ثانٍ & ثالث' },
    { id: 'b2', kind: 'list', title: 'بنود', items: ['أول', '', 'ثالث <مهم>'], ordered: true },
    { id: 'c3', kind: 'pagebreak' },
    { id: 'd4', kind: 'table', title: 'جدول مضاف' }
  ];
  d.tables.xd4 = {
    columns: [{ key: 'c1', label: 'البيان', type: 'text' }, { key: 'c2', label: 'العدد', type: 'count' }, { key: 'c3', label: 'تم', type: 'check' }],
    sections: [{ title: '', rows: [{ c1: 'أ', c2: '2', c3: true }, { c1: 'ب', c2: '3' }] }]
  };
  return d;
}

test('كل النماذج مع كل أنواع التخصيص: ملفات Word و Excel سليمة', () => {
  for (const t of TEMPLATES) {
    const d = richDoc(t.id);
    const m = documentModel(d, ENV.settings);
    assert.ok(modelHTML(m).length > 200, t.id);
    const docx = docxOf(d);
    for (const [name, xml] of Object.entries(docx)) if (name.endsWith('.xml') || name.endsWith('.rels')) assertWellFormed(xml, `${t.id} ${name}`);
    const xl = xlsxOf(d);
    for (const [name, xml] of Object.entries(xl)) if (name.endsWith('.xml') || name.endsWith('.rels')) assertWellFormed(xml, `${t.id} ${name}`);
    if (!t.certificate) {
      assert.match(docx['word/document.xml'], /<w:br w:type="page"\/>/, t.id + ' فاصل الصفحة في Word');
      assert.match(docx['word/document.xml'], /جدول مضاف/, t.id + ' الجدول المضاف في Word');
      assert.match(xl['xl/worksheets/sheet1.xml'] + xl['xl/sharedStrings.xml'], /ثالث &lt;مهم&gt;/, t.id + ' القائمة المضافة في Excel');
    }
  }
});

test('تخصيص أعمدة جدول النموذج: إخفاء وتسمية وعرض وترتيب وعمود إضافي', () => {
  const t = templateById('budget');
  const d = newDocument('budget', ENV);
  d.tables.main.sections = [{ title: 'وجبات', rows: [{ item: 'وجبة', count: '10', price: '25', x1: '5' }] }];
  d.tables.main.cfg = { item: { label: 'الصنف', width: 'xl' }, count: { hidden: true } };
  d.tables.main.extra = [{ key: 'x1', label: 'الخصم', type: 'number' }];
  d.tables.main.order = ['price', 'item', 'count', 'amount', 'x1'];
  const vis = columnsOf(t, d, 'main');
  assert.deepEqual(vis.map(c => c.key), ['price', 'item', 'amount', 'x1']);
  assert.equal(vis[1].label, 'الصنف');
  assert.equal(vis[1].width, 3);
  assert.equal(orderedColumns(t, d, 'main').find(c => c.key === 'count').hidden, true);
  // العمود المخفي يدخل في الحساب ولا يظهر في الجدول
  const c = computeTable(t, d, 'main');
  assert.equal(c.grand.amount, 250);
  const table = documentModel(d).blocks.find(b => b.kind === 'table');
  assert.deepEqual(table.columns.map(x => x.label), ['السعر', 'الصنف', 'المبلغ', 'الخصم']);
  // معادلة المبلغ تعتمد على عمود مخفي: تُكتب القيمة بدل المعادلة
  const sheet = xlsxOf(d)['xl/worksheets/sheet1.xml'];
  assert.ok(!/<f>[A-Z]+\d+\*[A-Z]+\d+<\/f>/.test(sheet), 'لا معادلة تشير إلى عمود مخفي');
  assert.match(sheet, /<v>250<\/v>/);
  // بعد إظهاره تعود المعادلة
  d.tables.main.cfg.count = {};
  assert.match(xlsxOf(d)['xl/worksheets/sheet1.xml'], /<f>[A-Z]+\d+\*[A-Z]+\d+<\/f>/);
});

test('خيارات الجدول: إلغاء الترقيم والإجماليات وطباعة الصفوف الفارغة', () => {
  const t = templateById('budget');
  const d = newDocument('budget', ENV);
  d.tables.main.sections = [{ title: 'أ', rows: [{ item: 'وجبة', count: '2', price: '10' }, {}, {}] }];
  let tm = documentModel(d).blocks.find(b => b.kind === 'table');
  assert.notEqual(tm.columns[0].label, 'م', 'الموازنة بدون ترقيم افتراضياً');
  assert.ok(tm.rows.some(r => r.type === 'total') && tm.rows.some(r => r.type === 'subtotal'));
  assert.equal(tm.rows.filter(r => r.type === 'data').length, 1);
  Object.assign(d.tables.main, { numbered: true, totals: false, keepBlank: true });
  tm = documentModel(d).blocks.find(b => b.kind === 'table');
  assert.equal(tm.columns[0].label, 'م');
  assert.ok(!tm.rows.some(r => r.type === 'total' || r.type === 'subtotal'), 'بدون صفوف إجمالي');
  assert.equal(tm.rows.filter(r => r.type === 'data').length, 3, 'الصفوف الفارغة تُطبع');
  assert.equal(computeTable(t, d, 'main').totals, false);
});

test('الشكل: الألوان وحجم الخط والترويسة والاتجاه في Word', () => {
  const d = newDocument('letter', ENV);
  d.texts = { body: 'نص' };
  const base = docxOf(d)['word/document.xml'];
  const sizes = (xml) => [...xml.matchAll(/<w:sz w:val="(\d+)"\/>/g)].map(m => +m[1]).reduce((a, b) => a + b, 0);
  d.style = { font: 'lg' };
  assert.ok(sizes(docxOf(d)['word/document.xml']) > sizes(base), 'الخط الكبير أكبر');
  d.style = { font: 'sm' };
  assert.ok(sizes(docxOf(d)['word/document.xml']) < sizes(base), 'الخط الصغير أصغر');
  assert.match(base, /rIdLogo/, 'الترويسة بالشعار افتراضياً');
  assert.match(base, new RegExp(THEMES.navy.primary, 'i'));
  d.style = { theme: 'green', font: 'lg', letterhead: false, orientation: 'landscape' };
  const st = styleOf(templateById('letter'), d);
  assert.deepEqual(st, { orientation: 'landscape', letterhead: false, theme: 'green', font: 'lg' });
  const x = docxOf(d)['word/document.xml'];
  assert.ok(!/rIdLogo/.test(x), 'بدون ترويسة');
  assert.ok(!new RegExp(`"${THEMES.navy.primary}"`, 'i').test(x), 'لا يبقى اللون الافتراضي');
  assert.match(x, new RegExp(THEMES.green.primary, 'i'));
  assert.match(x, /w:orient="landscape"/);
  const html = modelHTML(documentModel(d));
  assert.match(html, /no-head/);
  assert.match(html, new RegExp(`--dp-primary:#${THEMES.green.primary}`));
  assert.match(html, /--fs:1\.12/);
});

test('الحقول الإضافية تظهر كسطر بيانات، والفارغة لا تظهر', () => {
  const d = newDocument('memo', ENV);
  d.extraMeta = [{ label: 'المرفقات', value: 'صورة الإيصال' }, { label: 'فارغ', value: '' }];
  const m = documentModel(d);
  const meta = m.blocks.find(b => b.kind === 'meta');
  assert.deepEqual(meta.items, [['المرفقات', 'صورة الإيصال']]);
  assert.match(modelHTML(m), /المرفقات/);
});

test('العناوين والفقرات التلقائية: تغيير العنوان وتعديل النص وحذفه', () => {
  const d = newDocument('budget', ENV);
  d.tables.main.sections = [{ title: '', rows: [{ item: 'أ', count: '1', price: '1' }] }];
  d.labels = { 'table.main': 'تفاصيل الموازنة' };
  assert.equal(documentModel(d).blocks.find(b => b.kind === 'heading')?.text, 'تفاصيل الموازنة');
  const m = newDocument('minutes', ENV);
  m.autoTexts = { preamble: 'افتتاحية مكتوبة يدوياً' };
  let paras = documentModel(m).blocks.filter(b => b.kind === 'para').map(b => b.text);
  assert.ok(paras.includes('افتتاحية مكتوبة يدوياً'));
  m.autoTexts = { preamble: '' };
  paras = documentModel(m).blocks.filter(b => b.kind === 'para').map(b => b.text);
  assert.ok(!paras.some(p => /افتتاحية/.test(p)) && paras.length > 0, 'الفقرة المحذوفة لا تظهر');
});

test('الأقسام المضافة: الفارغ لا يُطبع، والجدول المضاف له إجمالي وخانات ☑', () => {
  const d = richDoc('memo');
  d.extraBlocks.push({ id: 'e5', kind: 'text', title: '', text: '   ' });
  const m = documentModel(d);
  const kinds = m.blocks.map(b => b.kind);
  assert.ok(kinds.includes('pagebreak') && kinds.includes('bullets'));
  const bl = m.blocks.find(b => b.kind === 'bullets' && b.items.includes('أول'));
  assert.deepEqual(bl.items, ['أول', 'ثالث <مهم>'], 'البنود الفارغة تُحذف');
  const t = templateById('memo');
  assert.deepEqual(tableKeysOf(t, d), ['xd4']);
  const c = computeTable(t, d, 'xd4');
  assert.equal(c.grand.c2, 5);
  const tm = m.blocks.find(b => b.kind === 'table');
  assert.deepEqual(tm.rows.filter(r => r.type === 'data').map(r => r.cells.at(-1).v), ['☑', '☐']);
  assert.ok(!m.blocks.some(b => b.kind === 'para' && !String(b.text).trim()), 'فقرة فارغة لا تُطبع');
  const html = modelHTML(m);
  assert.match(html, /dp-pagebreak/);
  assert.match(html, /ثالث &lt;مهم&gt;/);
});

test('الاستمارات والقوائم: حقول، اختيارات، ومواد القرار مرقمة', () => {
  const d = newDocument('student-registration', ENV);
  d.forms = { student: { name: 'أحمد علي', shift: 'صباحي' }, programs: { list: ['فن'] } };
  const m = documentModel(d);
  const f = m.blocks.find(b => b.kind === 'fields');
  assert.ok(f.items.some(x => x.value === 'أحمد علي'));
  const all = m.blocks.filter(b => b.kind === 'fields').flatMap(b => b.items.map(x => x.value)).join(' ');
  assert.match(all, /☑ فن/, 'الاختيار المحدد');
  assert.match(all, /☐ تعليم/, 'البرامج من إعدادات الجمعية');
  const word = docxOf(d)['word/document.xml'];
  assert.match(word, /أحمد علي/);
  const dec2 = newDocument('decision', ENV);
  dec2.lists = { articles: ['تشكيل لجنة', 'يعمل به من تاريخه'] };
  const bl = documentModel(dec2).blocks.find(b => b.kind === 'bullets');
  assert.deepEqual(bl.leads, ['مادة (1):', 'مادة (2):']);
  assert.match(docxOf(dec2)['word/document.xml'], /مادة \(2\):/);
  assert.match(xlsxOf(dec2)['xl/sharedStrings.xml'] + xlsxOf(dec2)['xl/worksheets/sheet1.xml'], /تشكيل لجنة/);
});

test('توزيع حقول الاستمارة على الصفوف', () => {
  const rows = fieldRows([{ label: 'أ' }, { label: 'ب' }, { label: 'ج', wide: true }, { label: 'د' }]);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].length, 2);
  assert.equal(rows[1][0].item.label, 'ج');
  assert.equal(rows[1][0].span, 3, 'الحقل العريض في صف وحده');
  assert.equal(rows[2][0].span, 3, 'الحقل الأخير المنفرد يمتد');
});

test('الشهادات: صفحة لكل اسم بإطار وبدون تذييل، والأسماء في Excel', () => {
  const d = newDocument('certificate', ENV);
  d.meta.reason = 'تقديراً للتميز';
  d.tables.main.sections = [{ title: '', rows: [{ name: 'منى' }, { name: '' }, { name: 'يوسف', reason: 'نص خاص' }] }];
  const m = documentModel(d, ENV.settings);
  const pages = m.blocks.filter(b => b.kind === 'cert');
  assert.deepEqual(pages.map(p => p.name), ['منى', 'يوسف']);
  assert.deepEqual(pages.map(p => p.text), ['تقديراً للتميز', 'نص خاص']);
  assert.equal(m.blocks.filter(b => b.kind === 'pagebreak').length, 1);
  assert.equal(m.noFooter, true);
  assert.equal(figureOf(d).value, '2');
  const html = modelHTML(m);
  assert.match(html, /is-cert/);
  assert.ok(!/dp-footer/.test(html), 'بدون تذييل');
  const docx = docxOf(d);
  assert.match(docx['word/document.xml'], /<w:pgBorders/);
  assert.ok(!/footerReference/.test(docx['word/document.xml']), 'بدون تذييل في Word');
  assert.match(docx['word/document.xml'], /يوسف/);
  const xl = xlsxOf(d);
  assert.match(xl['xl/sharedStrings.xml'] + xl['xl/worksheets/sheet1.xml'], /منى/);
  // بدون أسماء: شهادة واحدة فارغة
  d.tables.main.sections = [{ title: '', rows: [{}] }];
  assert.equal(documentModel(d).blocks.filter(b => b.kind === 'cert').length, 1);
});

test('حفظ مستند كنموذج ثم إنشاء مستند منه', () => {
  const src = newDocument('budget', ENV);
  Object.assign(src, {
    _id: 'doc1', createdAt: 1, updatedAt: 2, createdBy: 'u', updatedBy: 'u', createdByName: 'أ', ref: '15/2026',
    title: 'موازنة البرنامج', style: { theme: 'green' }, labels: { 'table.main': 'البنود' }
  });
  src.tables.main.cfg = { count: { hidden: true } };
  src.tables.main.sections = [{ title: 'وجبات', rows: [{ item: 'وجبة', count: '10', price: '25' }, { item: 'عصير' }] }];
  src.texts = { notes: 'ملاحظة' };
  const tpl = templateFromDoc(src, { name: 'موازنة نموذجية', desc: 'وصف', category: 'finance' });
  assert.equal(tpl.isTemplate, true);
  assert.deepEqual(tpl.tpl, { name: 'موازنة نموذجية', desc: 'وصف', category: 'finance' });
  for (const k of ['_id', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'createdByName']) assert.ok(!(k in tpl), k + ' يُحذف');
  assert.equal(tpl.ref, '');
  assert.equal(tpl.tables.main.sections[0].title, 'وجبات', 'عناوين الأقسام تبقى');
  assert.equal(tpl.tables.main.sections[0].rows.length, 2, 'عدد الصفوف يبقى');
  assert.ok(tpl.tables.main.sections[0].rows.every(isBlankRow), 'الصفوف تُفرّغ');
  assert.deepEqual(tpl.tables.main.cfg, { count: { hidden: true } });
  assert.equal(tpl.texts.notes, 'ملاحظة', 'الفقرات تبقى افتراضياً');
  assert.deepEqual(tpl.style, { theme: 'green' });
  assert.ok(src.tables.main.sections[0].rows[0].item, 'المستند الأصلي لا يتغير');
  const keep = templateFromDoc(src, { name: 'x', clearTables: false, clearTexts: true, clearFields: true });
  assert.equal(keep.tables.main.sections[0].rows[0].item, 'وجبة');
  assert.ok(!keep.texts.notes, 'تفريغ الفقرات');
  assert.equal(keep.title, 'موازنة البرنامج', 'العنوان المكتوب يبقى');
  const doc = docFromTemplate({ ...tpl, _id: 'tpl9' }, { today: '2027-01-05' });
  assert.ok(!doc.isTemplate && !doc.tpl && !doc._id);
  assert.equal(doc.fromTemplate, 'tpl9');
  assert.equal(doc.fromTemplateName, 'موازنة نموذجية');
  assert.equal(doc.date, '2027-01-05');
  assert.deepEqual(doc.labels, { 'table.main': 'البنود' });
  assert.equal(documentModel(doc).blocks.find(b => b.kind === 'heading').text, 'البنود');
});

test('مقارنة عروض الأسعار: أسماء الموردين في الأعمدة وأقل عرض', () => {
  const d = newDocument('price-comparison', ENV);
  d.meta = { ...d.meta, subject: 'أدوات', s1: 'الأمل', s2: 'النور', s3: '' };
  d.tables.main.sections = [{ title: '', rows: [{ item: 'قلم', qty: '10', p1: '5', p2: '4', p3: '6' }, { item: 'كراسة', qty: '2', p1: '10', p2: '12', p3: '9' }] }];
  const cols = computeTable(templateById('price-comparison'), d, 'main').cols.map(c => c.title);
  assert.ok(cols.includes('سعر الأمل') && cols.includes('إجمالي النور'));
  const c = computeTable(templateById('price-comparison'), d, 'main');
  assert.equal(c.grand.t1, 70); assert.equal(c.grand.t2, 64); assert.equal(c.grand.t3, 78);
  assert.match(figureOf(d).label, /النور/);
  assert.match(footerLines(d)[0], /النور بمبلغ 64/);
});

test('شهادة الخبرة بصيغة المذكر والمؤنث، ومحضر الجرد يحسب الفرق', () => {
  const d = newDocument('experience-certificate', ENV);
  d.meta = { ...d.meta, name: 'سارة', job: 'مدرسة', from: '2024-01-01', gender: 'أنثى' };
  let text = documentModel(d).blocks.map(b => b.text).join(' ');
  assert.match(text, /السيدة\/ سارة/);
  assert.match(text, /تعمل لديها/);
  d.meta.gender = 'ذكر'; d.meta.to = '2025-06-30';
  text = documentModel(d).blocks.map(b => b.text).join(' ');
  assert.match(text, /السيد\/ سارة/);
  assert.match(text, /عمل لديها .* إلى 30 يونيو 2025/);
  const inv = newDocument('inventory', ENV);
  inv.tables.main.sections = [{ title: 'المخزن', rows: [{ item: 'كرسي', book: '20', actual: '17' }] }];
  assert.equal(computeTable(templateById('inventory'), inv, 'main').sections[0].rows[0].diff, -3);
});
