import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TEMPLATES, CATEGORIES, newDocument, computeTable, templateById, documentModel, modelHTML, dayDate, num, fileNameOf,
  figureOf, thumbSVG, footerTextOf, isBlankRow
} from '../js/doctemplates.js';
import { buildDocx, buildXlsx, zip, crc32, colLetter, sheetName } from '../js/ooxml.js';

/** قراءة ملف ZIP غير مضغوط (للتحقق مما نكتبه) */
function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = {};
  let p = 0;
  const dec = new TextDecoder();
  while (dv.getUint32(p, true) === 0x04034b50) {
    const crc = dv.getUint32(p + 14, true), size = dv.getUint32(p + 18, true);
    const nlen = dv.getUint16(p + 26, true), xlen = dv.getUint16(p + 28, true);
    const name = dec.decode(bytes.slice(p + 30, p + 30 + nlen));
    const data = bytes.slice(p + 30 + nlen + xlen, p + 30 + nlen + xlen + size);
    assert.equal(crc32(data), crc, 'CRC ' + name);
    out[name] = data;
    p += 30 + nlen + xlen + size;
  }
  return out;
}
const text = (b) => new TextDecoder().decode(b);

test('crc32 و zip', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  const files = unzip(zip([['a.txt', 'مرحبا'], ['b/c.xml', '<x/>']]));
  assert.equal(text(files['a.txt']), 'مرحبا');
  assert.equal(text(files['b/c.xml']), '<x/>');
  assert.equal(colLetter(0), 'A'); assert.equal(colLetter(25), 'Z'); assert.equal(colLetter(26), 'AA');
  assert.equal(sheetName('كشف [1]: مايو/2026'), 'كشف  1   مايو 2026');
});

test('أدوات التاريخ والأرقام', () => {
  assert.equal(dayDate('2026-06-01'), 'الاثنين 1-6-2026');
  assert.equal(num('١٢٬٥٠٠٫٥'), 12500.5);
  assert.equal(num('2,300'), 2300);
  assert.equal(num(''), 0);
});

test('كشف المرتبات يطابق حسابات الشيت الأصلي', () => {
  const d = newDocument('payroll-sheet', { today: '2026-05-31' });
  d.params = { raise: 10, retroMonths: 4, empIns: 11, erIns: 18.75 };
  d.tables.main.sections = [{ title: '', rows: [{ name: 'أ', insWage: '2300', old: '10850', tax: '1295.5' }, { name: 'ب', insWage: '0', old: '1850', tax: '' }] }];
  const c = computeTable(templateById('payroll-sheet'), d, 'main');
  const r = c.sections[0].rows[0];
  assert.equal(r.total, 11935);
  assert.equal(r.ins, 253);
  assert.equal(r.taxM, 11682);
  assert.equal(r.taxY, 140184);
  assert.equal(r.retro, 4340);
  assert.equal(r.net, 14726.5);
  assert.equal(r.er, 431.25);
  assert.equal(r.insAll, 684.25);
  assert.equal(c.grand.net, 14726.5 + 2775);
  // العنوان التلقائي من الشهر
  assert.equal(documentModel(d).title, 'كشف مرتبات العاملين لشهر مايو 2026');
});

test('الميزانية: إجمالي كل باب والمصاريف الإدارية والإجمالي العام', () => {
  const d = newDocument('budget', { today: '2026-01-01' });
  d.meta.project = 'مشروع اختبار';
  d.tables.main.sections = [
    { title: 'وجبات', rows: [{ item: 'وجبة', count: '2', price: '13440' }, { item: 'أدوات', count: '12', price: '330' }] },
    { title: 'الإيجار', rows: [{ item: 'فصول', count: '12', price: '2000' }] },
    { title: 'فارغ', rows: [] }
  ];
  const t = templateById('budget');
  const c = computeTable(t, d, 'main');
  assert.equal(c.sections[0].sub.amount, 30840);
  assert.equal(c.grand.amount, 54840);
  assert.deepEqual(c.summary, [5484, 60324]);

  const m = documentModel(d);
  assert.equal(m.title, 'ميزانية تقديرية لمشروع اختبار لعام 2026');
  const xl = unzip(buildXlsx(m));
  const sheet = text(xl['xl/worksheets/sheet1.xml']);
  assert.match(sheet, /<f>B\d+\*C\d+<\/f><v>26880<\/v>/, 'معادلة المبلغ = العدد × السعر');
  assert.match(sheet, /<f>SUM\(D\d+:D\d+\)<\/f><v>30840<\/v>/, 'إجمالي الباب');
  assert.match(sheet, /<f>D\d+\+D\d+\+D\d+<\/f><v>54840<\/v>/, 'الإجمالي العام = مجموع الأبواب');
  assert.match(sheet, /<f>D\d+\*10\/100<\/f><v>5484<\/v>/, 'المصاريف الإدارية');
  assert.match(sheet, /rightToLeft="1"/);
  assert.match(sheet, /<f>0<\/f>/, 'باب بلا بنود إجماليه صفر');
  assert.ok(xl['xl/styles.xml'] && xl['[Content_Types].xml'] && xl['xl/workbook.xml']);
});

test('كل النماذج تُنشأ وتُطبع وتُصدَّر بدون أخطاء', () => {
  const logo = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  for (const t of TEMPLATES) {
    const d = newDocument(t.id, { today: '2026-12-22', settings: { chairman: 'رئيس' }, employees: [{ name: 'موظف', baseSalary: 1000, allowances: 200 }], programs: ['تعليم'] });
    const m = documentModel(d, { chairman: 'رئيس' });
    assert.ok(m.title, t.id + ' له عنوان');
    const html = modelHTML(m);
    // الجداول الاختيارية لا تظهر وهي فارغة، والشهادة بلا ترويسة (اسم الجمعية داخل إطارها)
    if (!t.certificate && t.layout.some(i => i.kind === 'table' && !i.optional)) assert.match(html, /dp-table/, t.id + ' فيه جدول');
    if (t.certificate) assert.match(html, /dp-cert-org/, t.id + ' عليه اسم الجمعية');
    else assert.match(html, /dp-head/, t.id + ' عليه ترويسة الجمعية');
    assert.ok(CATEGORIES.some(c => c.id === t.category), t.id + ' له تصنيف');
    assert.match(thumbSVG(t), /^<svg [^>]*viewBox/, t.id + ' له صورة مصغرة');
    const docx = unzip(buildDocx(m, { logo }));
    const body = text(docx['word/document.xml']);
    assert.match(body, /<w:bidiVisual\/>/);
    assert.ok(docx['word/media/logo.png'], 'الشعار داخل ملف Word');
    if (t.orientation === 'landscape') assert.match(body, /w:orient="landscape"/);
    if (!m.noFooter) assert.match(text(docx['word/footer1.xml']), /PAGE.*NUMPAGES/s, 'ترقيم الصفحات في Word');
    const xl = unzip(buildXlsx(m, { logo }));
    const sheet = text(xl['xl/worksheets/sheet1.xml']);
    assert.match(sheet, /<sheetData>/);
    assert.match(sheet, /<oddFooter>&amp;R.*&amp;L.*&amp;P من &amp;N<\/oddFooter>/, 'ترقيم الصفحات في Excel');
    assert.match(sheet, /<drawing r:id="rId1"\/>/, 'الشعار في Excel');
    assert.ok(xl['xl/media/logo.png'] && xl['xl/drawings/drawing1.xml']);
    assert.ok(fileNameOf(d).length > 0);
  }
});

test('كشف المرتبات الجديد يُملأ من شؤون الموظفين', () => {
  const d = newDocument('payroll-sheet', { today: '2026-12-22', employees: [{ name: 'سعيد', baseSalary: 2000, allowances: 618 }] });
  assert.deepEqual(d.tables.main.sections[0].rows, [{ name: 'سعيد', old: 2618 }]);
  assert.equal(d.params.empIns, 11);
});

test('الجدول المخصص: الأعمدة من البيانات والرقمية لها إجمالي', () => {
  const d = newDocument('custom');
  d.tables.main.sections[0].rows = [{ c1: 'أ', c3: '100' }, { c1: 'ب', c3: '50.5' }];
  const c = computeTable(templateById('custom'), d, 'main');
  assert.equal(c.grand.c3, 150.5);
  const m = documentModel(d);
  const table = m.blocks.find(b => b.kind === 'table');
  assert.deepEqual(table.columns.map(x => x.label), ['م', 'الاسم', 'البيان', 'المبلغ', 'التوقيع']);
  assert.equal(table.rows.at(-1).type, 'total');
});

test('النصوص الخاصة تُهرَّب في Word و Excel و HTML', () => {
  const d = newDocument('board-list');
  d.title = 'كشف <b>&"\'';
  d.tables.main.sections[0].rows = [{ name: 'a<script>\u0001' }];
  const m = documentModel(d);
  assert.doesNotMatch(modelHTML(m), /<script>|<b>&/);
  const body = text(unzip(buildDocx(m))['word/document.xml']);
  assert.match(body, /a&lt;script&gt;/);
  assert.doesNotMatch(body, /\u0001/);
  assert.match(text(unzip(buildXlsx(m))['xl/worksheets/sheet1.xml']), /a&lt;script&gt;/);
});

test('محضر الاجتماع: فقرة الافتتاح والتوقيعات من بيانات الجلسة', () => {
  const d = newDocument('minutes', { today: '2026-12-22', settings: { chairman: 'هاني' }, board: [{ name: 'أمير', boardRole: 'عضو' }] });
  d.meta.time = '18:30'; d.meta.secretary = 'أحمد'; d.meta.sessionNo = '3';
  const m = documentModel(d);
  assert.equal(m.title, 'محضر اجتماع مجلس الإدارة رقم (3)');
  assert.match(m.blocks[0].text, /الثلاثاء 22-12-2026.*6:30 مساءً.*برئاسة السيد\/ هاني/);
  assert.deepEqual(m.signatures, [{ label: 'أمين السر', name: 'أحمد' }, { label: 'رئيس الجلسة', name: 'هاني' }]);
  assert.equal(d.tables.attendees.sections[0].rows[0].name, 'أمير');
});

test('المبلغ بالحروف بعد إجمالي كشف المرتبات والميزانية', () => {
  const d = newDocument('payroll-sheet', { today: '2026-05-31' });
  d.tables.main.sections = [{ title: '', rows: [{ name: 'أ', insWage: '1000', old: '3000', tax: '' }] }];
  const m = documentModel(d);
  const box = m.blocks.find(b => b.kind === 'para' && b.box);
  assert.equal(box.text, 'إجمالي صافي المرتبات: 2,890.00 ج.م — ألفان وثمانمائة وتسعون جنيهاً فقط لا غير');
  assert.deepEqual(figureOf(d), { label: 'صافي المرتبات', value: '2,890.00 ج.م', money: true });

  const b = newDocument('budget', { today: '2026-01-01' });
  b.tables.main.sections = [{ title: 'باب', rows: [{ item: 'بند', count: '1', price: '1000' }] }];
  assert.match(documentModel(b).blocks.find(x => x.box).text, /1,100\.00 ج\.م — ألف ومائة جنيه فقط لا غير/);
});

test('الصفوف الفارغة لا تُطبع إلا في الكشوف التي تُملأ باليد', () => {
  const b = newDocument('budget', { today: '2026-01-01' });
  b.tables.main.sections = [{ title: 'باب', rows: [{}, { item: 'بند', count: '2', price: '5' }, { item: '  ' }] }];
  const rows = documentModel(b).blocks.find(x => x.kind === 'table').rows;
  assert.deepEqual(rows.map(r => r.type), ['section', 'data', 'subtotal', 'total', 'total', 'total']);
  assert.equal(isBlankRow({ a: ' ', b: '' }), true);
  assert.equal(isBlankRow({ a: 0 }), false);

  const mins = newDocument('minutes', { today: '2026-12-22' });
  const att = documentModel(mins).blocks.filter(x => x.kind === 'table')[0];
  assert.equal(att.rows.length, 3, 'كشف الحضور يحتفظ بالسطور الفارغة للتوقيع');
});

test('صفوف الجدول متبادلة الألوان، والإجمالي العام بخط مزدوج في Excel', () => {
  const d = newDocument('board-list');
  d.tables.main.sections[0].rows = [{ name: 'أ' }, { name: 'ب' }, { name: 'ج' }];
  const rows = documentModel(d).blocks.find(x => x.kind === 'table').rows;
  assert.deepEqual(rows.map(r => !!r.stripe), [false, true, false]);
  const b = newDocument('budget', { today: '2026-01-01' });
  b.tables.main.sections = [{ title: 'باب', rows: [{ item: 'بند', count: '1', price: '10' }] }];
  const styles = text(unzip(buildXlsx(documentModel(b)))['xl/styles.xml']);
  assert.match(styles, /<top style="double">/);
  assert.match(styles, /FF1E3A5F/, 'لون رأس الجدول');
});

test('الخطاب الرسمي: بدون جدول، والتحية والموضوع ونص الخطاب', () => {
  const d = newDocument('letter', { today: '2026-12-22' });
  d.meta = { to: 'مدير المديرية', subject: 'طلب تصريح', toTitle: 'مديرية التضامن' };
  d.texts.body = 'نتشرف بأن نرفع لسيادتكم...';
  d.ref = '15/2026';
  const m = documentModel(d, { chairman: 'هاني', orgAddress: 'القاهرة', orgPhone: '0100' });
  assert.equal(m.showTitle, false);
  assert.equal(m.title, 'خطاب: طلب تصريح');
  assert.deepEqual(m.docLine, { ref: '15/2026', date: '22/12/2026' });
  const texts = m.blocks.map(b => b.text);
  assert.equal(texts[0], 'السيد/ مدير المديرية\nمديرية التضامن');
  assert.ok(texts.includes('تحية طيبة وبعد،،،'));
  assert.ok(texts.includes('الموضوع: طلب تصريح'));
  assert.ok(texts.includes('نتشرف بأن نرفع لسيادتكم...'));
  assert.ok(!m.blocks.some(b => b.kind === 'table'));
  assert.equal(m.footer, 'جمعية مصر بكرة للتنمية — المشهرة برقم 5198 لسنة 2013   •   القاهرة   •   ت: 0100');
  assert.equal(footerTextOf({}), 'جمعية مصر بكرة للتنمية — المشهرة برقم 5198 لسنة 2013');
  const body = text(unzip(buildDocx(m))['word/document.xml']);
  assert.match(body, /الرقم: .*15\/2026/s);
  assert.doesNotMatch(body, /خطاب: طلب تصريح/, 'عنوان الخطاب لا يُطبع');
  const html = modelHTML(m);
  assert.match(html, /dp-para b u a-center">الموضوع: طلب تصريح/);
});

test('تقرير الأنشطة: إجمالي أيام التنفيذ لكل البرامج', () => {
  const d = newDocument('activities-report', { today: '2026-12-22' });
  assert.equal(d.meta.from, '2026-12-01');
  assert.equal(d.meta.period, 'شهر ديسمبر 2026');
  d.tables.main.sections = [
    { title: 'التعليم', rows: [{ activity: 'حصص', days: '12', beneficiaries: '40' }] },
    { title: 'الرياضة', rows: [{ activity: 'تمارين', days: '8', beneficiaries: '25' }] }
  ];
  assert.equal(computeTable(templateById('activities-report'), d, 'main').grand.days, 20);
  assert.equal(documentModel(d).title, 'تقرير الأنشطة عن شهر ديسمبر 2026');
  assert.deepEqual(figureOf(d), { label: 'أيام التنفيذ', value: '20' });
});
