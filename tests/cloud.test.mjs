// سكربت جوجل، دمج PDF، وروابط المستندات في Excel (بيانات وهمية): npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeGoogle } from './fakegoogle.mjs';
import { fixture } from './finance-fixture.mjs';
import { mergePdf, pdfPages, splitPdf } from '../js/docpdf.js';
import * as M from '../js/finance/models.js';
import { buildWorkbook } from '../js/finance/workbook.js';
import { renderXlsx } from '../js/xlsxpreview.js';

const s = (v) => ({ stringValue: v }), b = (v) => ({ booleanValue: v });
const docs = { boss: { role: s('Admin'), name: s('مدير') }, acc: { role: s('Teacher'), canManageFinance: b(true) }, t: { role: s('Teacher') }, off: { role: s('Admin'), active: b(false) }, old: { role: s('Admin'), loginUid: s('new1') }, new1: { aliasOf: s('old') } };
const G = () => fakeGoogle({ users: { uidOf: (t) => t && t.startsWith('T-') ? t.slice(2) : '', doc: (id) => docs[id] } });
const pdf = Buffer.from('%PDF-1.4 x').toString('base64');

test('السكربت يرفض غير المصرح لهم، ويقبل المدير والمالية وحساب الدخول البديل', () => {
  const g = G();
  for (const t of [undefined, 'bad', 'T-t', 'T-off', 'T-none', 'T-old']) assert.equal(g.post({ action: 'ping', token: t }).ok, false, String(t));
  for (const t of ['T-boss', 'T-acc', 'T-new1']) assert.equal(g.post({ action: 'ping', token: t }).ok, true, t);
});
test('الرفع: مجلدات مرتبة، رابط لأي شخص للعرض فقط، وإعادة الرفع لا تكرر الملف', () => {
  const g = G(), r = { action: 'upload', token: 'T-boss', id: 'a1', name: 'فاتورة.pdf', mime: 'application/pdf', data: pdf, path: ['2026', '2026-05', 'مشروع/أ'] }, x = g.post(r), y = g.post(r);
  assert.ok(x.ok); assert.equal(x.id, y.id); assert.equal(g.files.size, 1); assert.equal(x.size, 10); assert.match(x.url, /^https:\/\/drive\.google\.com\/file\/d\//);
  assert.equal(g.files.get(x.id).shared, 'any:view'); assert.equal(g.root.kids[0].kids[0].kids[0].kids[0].name, 'مشروع-أ');
  assert.equal(g.post({ ...r, mime: 'text/html' }).ok, false); assert.equal(g.post({ action: 'read', token: 'T-boss', id: x.id }).data, pdf);
  g.files.get(x.id).desc = 'ملف شخصي'; assert.equal(g.post({ action: 'read', token: 'T-boss', id: x.id }).ok, false); assert.equal(g.post({ action: 'trash', token: 'T-boss', id: x.id }).ok, false);
});
test('الإيميل: يتحقق من العناوين والمرفقات', () => {
  const g = G(), m = { action: 'mail', token: 'T-acc', to: ['a@b.org'], cc: ['c@d.org'], subject: 'تسوية', body: 'نص', files: [{ name: 'x.pdf', mime: 'application/pdf', data: pdf }] };
  assert.ok(g.post(m).ok); assert.equal(g.mails[0].cc, 'c@d.org'); assert.equal(g.mails[0].attachments.length, 1);
  for (const bad of [{ to: [] }, { to: ['a@b.org,x@y.org'] }, { to: ['ليس إيميل'] }]) assert.equal(g.post({ ...m, ...bad }).ok, false); assert.equal(g.mails.length, 1);
});
test('دمج صور وPDF في ملف واحد بالترتيب', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'), one = await mergePdf([{ mime: 'image/png', bytes: png }, { mime: 'image/png', bytes: png }], 'أ');
  assert.equal(await pdfPages(one), 2); assert.equal(await pdfPages(await mergePdf([{ mime: 'application/pdf', bytes: one }, { mime: 'image/png', bytes: png }])), 3);
  // صفحة JPEG تعود صورة كما هي، وغيرها يبقى PDF
  const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64'), parts = await splitPdf(await mergePdf([{ mime: 'image/jpeg', bytes: jpg }, { mime: 'application/pdf', bytes: one }]));
  assert.deepEqual(parts.map(p => p.mime), ['image/jpeg', 'application/pdf', 'application/pdf']); assert.equal(Buffer.compare(Buffer.from(parts[0].bytes), jpg), 0); assert.equal(await pdfPages(parts[1].bytes), 1);
  await assert.rejects(pdfPages(new Uint8Array([1, 2, 3])), /PDF/);
});
test('Excel: اسم المستند رابط يفتح Google Drive، والبند يفتح مستنده أو ورقة المستندات', async () => {
  const D = fixture(), P = D.projects[0], url = 'https://drive.google.com/file/d/abc/view?x=1&y=2', f = { projectId: P._id, funderId: 'F1', from: '2025-02', to: '2025-02' };
  const tx = D.transactions.filter(t => t.type === 'expense' && (t.period || t.date).startsWith('2025-02') && (t.lines || []).some(l => l.funderId === 'F1' && l.projectId === P._id));
  tx[0].docs = [{ id: 'd1', name: 'فاتورة 1.pdf', url, pages: 2 }]; tx[1].docs = [{ id: 'd2', name: 'أ.pdf', url }, { id: 'd3', name: 'ب.pdf' }];
  const m = M.withDocs(D, M.funderSettlement(D, { project: P, period: '2025-02', funderId: 'F1' }), f), bytes = buildWorkbook({ sheets: M.sheetsOf(m) }), raw = new TextDecoder().decode(bytes);
  assert.equal(M.sheetsOf(m).length, 2); assert.equal(M.docsOf(D, f).length, 3);
  assert.ok(raw.includes('Target="https://drive.google.com/file/d/abc/view?x=1&amp;y=2" TargetMode="External"')); assert.ok(raw.includes("location=\"'المستندات'!A1\"")); assert.ok(raw.includes('لم يُرفع بعد'));
  const [main, page] = await renderXlsx(bytes); assert.ok(main.html.includes('href="https://drive.google.com')); assert.ok(page.html.includes('>فاتورة 1.pdf</a>'));
  assert.equal(M.withDocs(D, m, { ...f, from: '2024-01', to: '2024-01' }), m);
});
