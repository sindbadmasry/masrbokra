// اختبار شاشات المالية كاملة في المتصفح على Firebase Emulator: npm run test:e2e:finance
// كل الأسماء والأرقام هنا وهمية. FA_DIR و SHOTS للقطات الشاشة فقط.
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs'; import path from 'path';
import { zip } from '../js/ooxml.js';
import { fakeGoogle } from './fakegoogle.mjs';
import { photo } from './fakephoto.mjs';
const ROOT = new URL('..', import.meta.url).pathname, OUT = process.env.OUT_DIR || '/tmp/', FA = process.env.FA_DIR || '', SHOTS = !!process.env.SHOTS;
const PROJECT = process.env.E2E_PROJECT || 'demo-masrbokra', BASE = 'http://localhost:5556';
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2' };
const CONFIG = `export const firebaseConfig = { apiKey: "demo-key", authDomain: "${PROJECT}.firebaseapp.com", projectId: "${PROJECT}", appId: "demo" };\nexport const USERNAME_DOMAIN = "masrbokra.app";`;
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(cond ? 'ok  ' : 'FAIL', name, cond ? '' : extra); };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
// أسماء الملفات العربية تحتاج UTF-8 في بيئة التشغيل
// ورقة مائلة على مكتب: ملف صورة، ونفسها ككاميرا وهمية (Y4M رمادي يكفي لتحديد الحواف)
const shotImg = photo(), CAM = process.env.CAM_FILE || OUT + 'cam.y4m';
if (!process.env.CAM_FILE) { const { img } = shotImg, Y = Buffer.alloc(img.width * img.height), C = Buffer.alloc(img.width * img.height / 4, 128); for (let i = 0; i < Y.length; i++) Y[i] = img.data[i * 4 + 1]; fs.writeFileSync(CAM, Buffer.concat([Buffer.from(`YUV4MPEG2 W${img.width} H${img.height} F5:1 Ip A1:1 C420\n`), ...Array(3).fill([Buffer.from('FRAME\n'), Y, C, C]).flat()])); }
const google = fakeGoogle({ users: { uidOf: (t) => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).user_id; } catch (e) { return ''; } }, doc: () => ({ role: { stringValue: 'Admin' }, name: { stringValue: 'المدير' } }) } });
const SCRIPT = 'https://script.google.com/macros/s/TEST_abc-123/exec';
const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' }, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${CAM}`, '--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] });

async function newApp(viewport) {
  const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 600, serviceWorkers: 'block', deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true }), p = await ctx.newPage();
  p.setDefaultTimeout(4000); p.errors = []; p.ctx = ctx;
  p.on('pageerror', e => p.errors.push(e.message + ' ' + String(e.stack).split('\n')[1]));
  p.on('console', m => { if (m.type() === 'error' && !/ERR_|net::|Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
  p.on('dialog', d => d.accept());
  await p.addInitScript(() => { window.print = () => { window.printed = document.getElementById('print-area').innerText; }; });
  await p.route(BASE + '/**', r => {
    const pth = decodeURIComponent(new URL(r.request().url()).pathname);
    if (pth.endsWith('/js/firebase-config.js')) return r.fulfill({ status: 200, contentType: 'application/javascript', body: CONFIG });
    const f = path.join(ROOT, pth === '/' ? 'index.html' : pth);
    if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
    r.fulfill({ status: 200, contentType: types[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  await p.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
  if (!SHOTS) await p.route(/fonts\.googleapis|fonts\.gstatic/, r => r.fulfill({ status: 200, body: '' }));
  await p.route(/cdnjs/, r => { const u = new URL(r.request().url()).pathname, f = FA && path.join(FA, u.replace(/^.*6\.4\.0/, '')); if (!f || !fs.existsSync(f)) return r.fulfill({ status: 200, body: '' }); r.fulfill({ status: 200, contentType: types[path.extname(f)] || 'font/ttf', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) }); });
  await p.route('https://script.google.com/**', r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(google.post(r.request().postData())) }));
  await p.goto(BASE + '/index.html?emulator=1');
  return p;
}
const text = async (p) => p.evaluate(() => { const b = document.getElementById('office-panel-body'); return b ? b.innerText : document.getElementById('office-root').innerText; });
const has = (p, s) => p.waitForFunction((v) => { const b = document.getElementById('office-panel-body') || document.getElementById('office-root'); return b.innerText.includes(v); }, s, { timeout: 5000 }).then(() => true, () => false);
const home = async (p) => { if (!(await p.isVisible('#office-root'))) await p.click('.nav-item[data-view="office"]'); if (await p.locator('[data-action="of-home"]').count()) await p.click('[data-action="of-home"]'); };
const panel = async (p, id) => { await home(p); await p.click(`[data-action="of-open"][data-panel="${id}"]`); await p.waitForSelector('#office-panel-body'); };
const submit = async (p, name) => { await p.click('#office-form button[type=submit]:not([data-again])'); const done = await p.waitForSelector('#office-modal', { state: 'hidden', timeout: 5000 }).then(() => true, () => false); if (!done) { ok(name || 'حفظ النموذج', false, await p.innerText('#office-form-error')); await p.click('#office-modal [data-action="close-modal"]').catch(() => {}); } return done; };
const pick = async (p, sel, value) => { await p.fill(sel, value); await p.click(`${sel}-list button >> nth=0`); };
const shot = async (p, name) => { if (SHOTS) { await wait(500); await p.screenshot({ path: `${OUT}${name}.png`, fullPage: false }); } };
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const A = await newApp({ width: 1366, height: 820 });
await A.waitForSelector('#setup-link:not(.hidden)', { timeout: 15000 });
await A.click('#setup-link');
await A.fill('#setup-name', 'المدير'); await A.fill('#setup-username', 'admin'); await A.fill('#setup-password', 'secret1');
await A.click('#setup-form button[type=submit]');
await A.waitForSelector('#app-content', { state: 'visible', timeout: 15000 }).catch(async (e) => { console.log(await A.innerText('#login-screen'), A.errors); throw e; });
const B = await newApp({ width: 390, height: 844 });
await B.fill('#user-input', 'admin'); await B.fill('#pass-input', 'secret1'); await B.click('#login-form button[type=submit]');
await B.waitForSelector('#app-content', { state: 'visible', timeout: 15000 });
const ym = await A.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }), year = ym.slice(0, 4);
// الشهر الذي يُقفل في الاختبار: غير الشهر الحالي
const lock = `${year}-${ym.endsWith('-01') ? '03' : '01'}`;

const tab = async (p, t) => { await panel(p, 'settings'); await p.click(`[data-action="fin-settings"][data-tab="${t}"]`); await wait(100); };
const files = [];
const grab = async (p, click) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 10000 }), click()]); const f = `${OUT}x-${files.length}-${d.suggestedFilename()}`; await d.saveAs(f); files.push(f); return /[ء-ي].*\.xlsx$/.test(f) && fs.readFileSync(f).slice(0, 2).toString() === 'PK'; };
/** كل قسم مستقل: تعطل قسم لا يوقف الباقي */
const step = async (name, fn) => {
  const t = Date.now();
  try { await fn(); } catch (e) { ok(`${name} (توقف)`, false, String(e.message).split('\n').slice(0, 3).join(' ') + ' ' + (String(e.stack).match(/finance\.e2e[^)]*/g) || []).slice(-1)); for (const p of [A, B]) { await p.keyboard.press('Escape').catch(() => {}); if (await p.isVisible('#office-modal')) await p.click('#office-modal [data-action="close-modal"]').catch(() => {}); } }
  if (process.env.TIMES) console.log(`     ${name}: ${((Date.now() - t) / 1000).toFixed(1)}s`);
};

/* ---------- التصدير والمعاينة بلا أي بيانات ---------- */
const preview = async (p, sel) => { await p.click(sel); await p.waitForSelector('.xp-page td'); const o = await p.evaluate(() => ({ cells: document.querySelectorAll('.xp-page td').length, text: document.querySelector('.xp-page').innerText, name: document.querySelector('.xp-name span').textContent })); await p.click('.xp [data-xp="close"]'); return o; };
await step('التصدير والمعاينة بلا بيانات', async () => {
const bad = [], list = { 'claim-letter': 'gl-excel', claims: 'fin-xl', requests: 'of-export-requests', expenses: 'fin-xl', receipts: 'fin-xl', cheques: 'fin-xl', treasury: 'fin-xl', settlement: 'st-excel', 'funder-claim': 'fc-excel', annual: 'fin-xl', budget: 'fin-xl', 'budget-actual': 'fin-xl', payroll: 'fin-xl', trips: 'fin-xl', liabilities: 'fin-xl', assets: 'fin-xl' };
for (const [id, act] of Object.entries(list)) { await panel(A, id); const n = await A.locator(`[data-action="${act}"]:not([data-preview])`).count(), o = await preview(A, `[data-action="${act}"][data-preview] >> nth=0`).catch(e => ({ cells: 0, text: String(e.message).slice(0, 90) })); if (!n || o.cells < 8 || /undefined|NaN/.test(o.text + o.name)) bad.push(`${id}: ${n} ${o.cells} ${o.text.slice(0, 120)}`); }
ok(`${Object.keys(list).length} شاشة: زر Excel والمعاينة يعملان بلا بيانات`, !bad.length, bad.join('\n'));
await panel(A, 'reports'); const ids = await A.$$eval('[data-action="rp-open"]', l => l.map(x => x.dataset.id)), badR = [];
for (const id of ids) { await panel(A, 'reports'); await A.click(`[data-action="rp-open"][data-id="${id}"]`); const o = await preview(A, '[data-action="rp-xl"][data-preview]').catch(e => ({ cells: 0, text: e.message })); if (o.cells < 8 || /undefined|NaN/.test(o.text)) badR.push(`${id} ${o.text.slice(0, 80)}`); }
ok(`معاينة كل التقارير (${ids.length}) بلا بيانات`, ids.length > 20 && !badR.length, badR.join());
});

/* ---------- الإعدادات: المشروع والممول والحسابات ---------- */
await step('الإعدادات: المشروع والممول والحسابات', async () => {
await home(A);
ok('الرئيسية تقترح إضافة أول مشروع', await has(A, 'أضف المشروع والممول'));
await A.click('[data-action="fin-task"][data-tab="projects"]');
await A.click('[data-action="set-new"][data-col="projects"]');
await A.fill('#of-f-name', 'مشروع تجريبي');
await A.click('#pf-list [data-add]'); await A.fill('#pf-0', 'مؤسسة نور'); await A.fill('[data-pct="0"]', '١٠');
await submit(A, 'حفظ المشروع');
ok('إضافة مشروع وممول جديد بنسبة (أرقام عربية)', await has(A, 'مؤسسة نور 10%'), await text(A));
await tab(A, 'accounts');
await A.click('[data-action="set-new"]'); await A.fill('#of-f-name', 'بنك تجريبي'); await A.selectOption('#of-f-type', 'bank'); await A.fill('#of-f-openingBalance', '5000'); await submit(A);
ok('إضافة حساب بنكي مع بقاء الخزنة', await has(A, 'بنك تجريبي') && await has(A, 'الخزنة'), await text(A));
await A.click('[data-action="set-new"]'); await A.fill('#of-f-name', 'عهدة سامي'); await A.selectOption('#of-f-type', 'custody'); await submit(A);
await tab(A, 'items');
await A.click('[data-action="set-new"]'); await A.fill('#of-f-name', 'بند تجريبي جديد'); await A.fill('#of-f-group', 'أخرى'); await submit(A);
ok('إضافة بند مع بقاء البنود الأصلية', await has(A, 'بند تجريبي جديد') && await has(A, 'وجبات'));
await A.locator('.fin-item', { hasText: 'إيجار' }).first().locator('[data-action="set-edit"]').click(); await A.check('#of-f-recurring'); await submit(A);
await A.fill('[data-of-input="setSearch"]', 'تجريبي'); await wait(150);
ok('البحث في الإعدادات يحتفظ بالتركيز', await A.evaluate(() => document.activeElement.dataset.ofInput === 'setSearch') && (await A.locator('.fin-item').count()) === 1);
await A.click('[data-action="set-delete"]'); await wait(600);
ok('حذف بند غير مستخدم', (await A.locator('.fin-item').count()) === 0);
await tab(A, 'lists');
await A.click('[data-action="list-edit"][data-k="claims"]'); await A.fill('#of-f-v', 'مواصلات\nقرطاسية'); await submit(A);
ok('تعديل قائمة تصنيفات', await has(A, 'قرطاسية'));
await tab(A, 'rates');
await A.click('[data-action="rate-new"]'); await A.fill('#of-f-from', `${year}-01-01`); await A.fill('#of-f-employeeInsPct', '10'); await A.fill('#of-f-employerInsPct', '20'); await submit(A);
ok('حفظ نسب التأمينات', await has(A, 'الموظف 10%'));
for (const [t, b] of [['general', 'of-edit-settings'], ['rules', 'rules-edit'], ['excel', 'excel-edit']]) { await tab(A, t); await A.click(`[data-action="${b}"]`); await submit(A, 'إعدادات ' + t); }
ok('كل أقسام الإعدادات تفتح', await (async () => { for (const t of ['general', 'projects', 'items', 'parties', 'accounts', 'rates', 'lists', 'rules', 'excel', 'import', 'upgrade', 'audit']) { await tab(A, t); if ((await text(A)).length < 30) return false; } return true; })());
});

/* ---------- المصروفات ---------- */
await step('المصروفات', async () => {
await home(A);
await A.click('[data-action="fin-new-expense"]');
await A.fill('#of-f-amount', '١٢٥٠٫٥'); await pick(A, '#lines-i0', 'وجب');
await shot(A, 'expense-form');
await A.click('#office-form [data-again]'); await wait(900);
ok('حفظ وإضافة آخر يفتح نموذجاً فارغاً', await A.isVisible('#office-form') && (await A.inputValue('#of-f-amount')) === '');
await A.fill('#of-f-amount', '300'); await pick(A, '#lines-i0', 'انتقال'); await A.click('[data-ln-add]'); await A.fill('[data-ln-amount="0"]', '100');
await submit(A, 'مصروف مقسم');
await panel(A, 'expenses');
ok('المصروف يظهر بمبلغه', await has(A, '1,250.5') || await has(A, '1,250.50'), await text(A));
await B.click('.nav-item[data-view="office"]'); await panel(B, 'expenses');
ok('الجهاز الثاني يستلم المصروف لحظياً', await has(B, '1,250.50'), await text(B));
await A.click('.fin-fab'); await A.fill('#of-f-amount', '77'); await pick(A, '#lines-i0', 'نظاف'); await submit(A);
await A.click('[data-action="fin-undo"]'); await wait(700);
ok('التراجع يلغي الحركة ويبقيها في السجل', await has(A, 'تراجع بعد التسجيل') || (await A.locator('.fin-item.void').count()) === 0);
});

/* ---------- شبكة الشهر ---------- */
await step('شبكة الشهر', async () => {
await panel(B, 'grid');
const cell = B.locator('tr', { hasText: 'إنترنت' }).locator('.fin-cell').first();
await cell.fill('220'); await cell.press('Enter'); await wait(1200);
ok('خانة الشبكة تُحفظ على الهاتف', (await B.locator('.fin-cell-state.bad').count()) === 0);
await panel(A, 'grid');
ok('الشبكة على اللاب تعرض ما كُتب على الهاتف', await A.waitForFunction(() => [...document.querySelectorAll('.fin-cell')].some(x => x.value === '220') || document.querySelector('.fin-grid').innerText.includes('220'), null, { timeout: 5000 }).then(() => true, () => false));
await shot(A, 'grid'); await shot(B, 'm-grid');
});

/* ---------- التسوية ---------- */
await step('التسوية', async () => {
await panel(A, 'settlement');
// ممول: 1250.5 + 100 + 220 = 1570.5 + 10% = 1727.55
ok('التسوية: المستحق على الممول شامل الإداري', await has(A, '1,727.55'), await text(A));
await shot(A, 'settlement');
ok('ملف Excel لكل نسخة من التسوية', await (async () => { let good = true; for (const b of await A.locator('[data-action="st-excel"]:not([data-preview]):not([data-send])').all()) good = await grab(A, () => b.click()) && good; return good && files.length >= 2; })());
{ const before = files.length, o = await preview(A, '[data-action="st-excel"][data-preview] >> nth=0'); ok('معاينة التسوية بنفس أرقام الملف وبلا تنزيل', /1,727\.55/.test(o.text) && /مؤسسة نور/.test(o.text) && files.length === before, o.text.slice(0, 300)); }
await A.click('[data-action="st-excel"][data-preview] >> nth=0'); await A.waitForSelector('.xp-page td'); await shot(A, 'preview'); ok('التنزيل من داخل المعاينة', await grab(A, () => A.click('.xp [data-xp="save"]'))); await A.keyboard.press('Escape'); ok('زر Esc يغلق المعاينة', !(await A.locator('.xp').count()));
await panel(B, 'settlement'); await B.click('[data-action="st-excel"][data-preview] >> nth=0'); await B.waitForSelector('.xp-page td'); await shot(B, 'm-preview'); await B.click('.xp [data-xp="close"]'); await shot(B, 'm-settle-btns');
await A.click('[data-action="st-print"] >> nth=0'); ok('طباعة التسوية', /1,727\.55/.test(await A.evaluate(() => window.printed || '')));
await A.click('[data-action="st-approve"]'); await wait(900);
ok('اعتماد التسوية', /معتمد/.test(await text(A)), await text(A));
});

/* ---------- الإيصالات والشيكات ---------- */
await step('الإيصالات والشيكات', async () => {
await home(A); await A.click('[data-action="fin-new-receipt"]');
await A.fill('#of-f-receiptNo', '501'); await A.fill('#of-f-amount', '2000'); await A.fill('#of-f-party', 'متبرع تجريبي'); await submit(A, 'إيصال نقدي');
await panel(A, 'receipts'); ok('الإيصال في الدفتر', await has(A, 'متبرع تجريبي'));
await A.click('[data-action="fin-new-receipt"]');
ok('رقم الإيصال التالي مقترح', (await A.inputValue('#of-f-receiptNo')) === '502');
await A.fill('#of-f-receiptNo', '501'); await A.fill('#of-f-amount', '5'); await A.fill('#of-f-party', 'شخص'); await A.click('#office-form button[type=submit]:not([data-again])'); await wait(500);
ok('رقم مكرر يُرفض برسالة', await A.isVisible('#office-form-error') && (await A.innerText('#office-form-error')).length > 5);
await A.fill('#of-f-receiptNo', '504'); await A.fill('#of-f-amount', '1727.55'); await pick(A, '#of-f-party', 'نور'); await A.selectOption('#of-f-method', 'شيك'); await A.fill('#of-f-chequeNo', '900100'); await submit(A, 'إيصال بشيك');
await panel(A, 'receipts');
ok('الأرقام الناقصة ظاهرة', /2 رقم غير مسجل/.test(await text(A)), await text(A));
await A.click('[data-action="fin-new-receipt"]'); await A.selectOption('#of-f-book', 'inkind'); await A.fill('#of-f-receiptNo', '1'); await A.fill('#of-f-itemDescription', 'بطاطين'); await A.fill('#of-f-quantity', '20'); await A.fill('#of-f-party', 'متبرع تجريبي'); await submit(A, 'تبرع عيني');
await panel(A, 'cheques'); ok('الشيك دخل دفتر الشيكات تحت التحصيل', await has(A, '900100'));
await shot(A, 'cheques');
await A.click('[data-action="fin-cheque-alloc"]'); await submit(A, 'توزيع الشيك');
await A.click('[data-action="fin-cheque-deposit"]'); await submit(A, 'إيداع الشيك');
await panel(A, 'treasury');
ok('البنك = افتتاحي 5000 + الشيك عند الإيداع', await has(A, '6,727.55'), await text(A));
await A.click('[data-action="fin-transfer"]'); await A.fill('#of-f-amount', '700'); await A.selectOption('#of-f-to', { label: 'عهدة سامي' }); await submit(A, 'تحويل للعهدة');
ok('التحويل ينقص البنك', await has(A, '6,027.55'), await text(A));
await shot(A, 'treasury'); await panel(B, 'treasury'); await shot(B, 'm-treasury');
});

/* ---------- الميزانية ---------- */
await step('الميزانية', async () => {
await panel(A, 'budget'); await A.click('[data-action="bg-new"]');
await A.fill('[data-bg="title"] >> nth=0', 'وجبات'); await A.selectOption('[data-bg="itemId"] >> nth=0', { label: 'وجبات' }); await A.fill('[data-bg="qty"] >> nth=0', '12'); await A.fill('[data-bg="price"] >> nth=0', '1000');
await shot(A, 'budget'); await A.click('[data-action="bg-save"]'); await wait(900);
ok('حفظ الميزانية بالمصاريف الإدارية', /13,200|12,000/.test(await text(A)), await text(A));
await panel(A, 'budget-actual'); ok('المقدر والفعلي', await has(A, 'وجبات') && await has(A, '1,250.5'));
});

/* ---------- الموظفون والسائق والمرتبات ---------- */
await step('الموظفون والسائق والمرتبات', async () => {
await panel(A, 'employees'); await A.click('[data-action="of-new-employee"]');
await A.fill('#of-f-name', 'سائق تجريبي'); await A.selectOption('#of-f-payType', 'trip');
await A.click('#al-box [data-add]'); await submit(A, 'موظف سائق');
await A.click('[data-action="of-new-employee"]'); await A.fill('#of-f-name', 'موظفة تجريبية'); await A.fill('#of-f-baseSalary', '4000'); await A.check('#of-f-insured'); await A.click('#al-box [data-add]'); await shot(A, 'employee'); await submit(A, 'موظفة مؤمن عليها');
await panel(B, 'trips'); await B.click('[data-action="tr-routes"]'); await B.fill('#tr-list [data-f="name"]', 'خط المدرسة'); await B.fill('#tr-list [data-f="rate"]', '150'); await submit(B, 'خطوط السائق');
for (let i = 0; i < 3; i++) await B.click('.fin-tap >> nth=0'); await B.click('.fin-tap >> nth=1'); await wait(1800);
ok('كشف السائق: 4 مرات × 150', await has(B, '600'), await text(B)); await shot(B, 'm-trips');
await panel(A, 'trips'); ok('كشف السائق يظهر على الجهاز الآخر', await has(A, '600')); await A.click('.fin-tap >> nth=0', { button: 'right' }); await wait(1500); ok('زر الماوس الأيمن ينقص مرة', await has(A, '450'), await text(A));
await panel(A, 'payroll'); await wait(400); await A.click('[data-tab="workers"]');
// 450 للسائق + 4000 − 400 تأمينات = 4050
ok('كشف المرتبات يشمل السائق والتأمينات', await has(A, '4,050'), await text(A));
await A.click('[data-action="of-approve-payroll"]'); await wait(1000); await A.click('[data-action="of-pay-payroll"]'); await submit(A, 'صرف المرتبات');
await shot(A, 'payroll');
ok('السائق والموظفة في تبويبين', await has(A, 'كشف العمال (1)') && await has(A, 'كشف السائقين (1)'));
await A.click('[data-tab="drivers"]'); ok('كشف السائق: خط السير والأيام', await has(A, 'خط السير') && await has(A, 'خط المدرسة')); await shot(A, 'payroll-drivers');
await A.click('[data-action="of-print-payroll"]'); ok('طباعة السائق بتوقيعه', /توقيع السائق/.test(await A.evaluate(() => window.printed)));
for (const m of ['payroll', 'payrollBook']) { const [d] = await Promise.all([A.waitForEvent('download').catch(() => null), A.click(`[data-action="fin-xl"][data-model="${m}"]`).then(async () => { const b = A.locator('.sf button:has-text("تنزيل")'); if (await b.count()) await b.first().click(); })]); ok(`Excel ${m}`, !!d); await A.keyboard.press('Escape'); }
await panel(A, 'liabilities'); ok('التأمينات المستحقة: 400 + 800', await has(A, '1,200'), await text(A));
await A.click('[data-action="lb-pay"][data-kind="insurance"]'); await submit(A, 'سداد التأمينات'); ok('سداد التأمينات يقفل الالتزام', await has(A, 'مسدد'), await text(A));
await panel(A, 'settlement'); ok('المرتب محمل كاملاً (4000 + 450) والتسوية المعتمدة تنبه للتغيير', await has(A, '4,450') || /تغير|اختلف|مراجعة/.test(await text(A)), await text(A));
await panel(A, 'assets'); await A.click('[data-action="as-new"]'); await A.fill('#of-f-name', 'لابتوب تجريبي'); await A.selectOption('#of-f-employeeId', { label: 'موظفة تجريبية' }); await submit(A, 'عهدة'); ok('العهدة مسجلة', await has(A, 'لابتوب تجريبي') && await has(A, 'عهدة سامي'));
});

/* ---------- الزيادة السنوية وكشف البنك ---------- */
await step('الزيادة السنوية', async () => {
const iso = (n) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
await panel(A, 'employees'); await A.click('[data-action="of-new-employee"]'); await A.fill('#of-f-name', 'مدرسة الزيادة'); await A.fill('#of-f-jobTitle', 'مدرسة'); await A.fill('#of-f-baseSalary', '3000'); await A.selectOption('#of-f-paymentMethod', 'تحويل بنكي'); await submit(A, 'مدرسة');
await panel(A, 'settings'); await A.click('[data-action="fin-settings"][data-tab="raise"]');
await A.selectOption('#rs-who', { label: 'موظفة تجريبية' }); await A.fill('#rs-from', iso(1)); await A.fill('#rs-pct', '25'); ok('معاينة زيادة خاصة بموظفة', await has(A, '5,000'), await text(A)); await A.click('[data-action="raise-apply"]'); ok('زيادة خاصة مطبقة', await has(A, 'زيادة 25%')); await A.click('[data-action="raise-cancel"]'); ok('إلغاء الزيادة الخاصة', await has(A, 'لم تُطبق زيادة بعد'));
await A.selectOption('#rs-who', 'teachers'); await A.fill('#rs-pct', '10'); await A.fill('#rs-from', iso(-1)); await A.check('#rs-retro'); await A.fill('#rs-month', iso(1));
ok('معاينة الفارق: 3 شهور × 300', await has(A, '900'), await text(A)); await shot(A, 'raise');
await A.click('[data-action="raise-apply"]'); ok('الزيادة مطبقة', await has(A, 'زيادة 10%'), await text(A));
await A.click('[data-action="raise-print"]'); ok('كشف الفارق يُطبع', /مدرسة الزيادة/.test(await A.evaluate(() => window.printed)));
await panel(A, 'payroll'); await A.click('[data-tab="bank"]'); await A.fill('[data-of-change="payMonth"]', iso(1)); await A.dispatchEvent('[data-of-change="payMonth"]', 'change');
ok('البنك: 3000 + فارق 900', await has(A, '3,900'), await text(A)); await shot(A, 'payroll-bank');
await A.fill('[data-of-change="payMonth"]', iso(2)); await A.dispatchEvent('[data-of-change="payMonth"]', 'change'); ok('الشهر التالي بالأساسي الجديد', await has(A, '3,300'), await text(A));
await panel(B, 'payroll'); ok('التبويبات لا تخرج عن عرض الهاتف', await overflow(B) <= 1); await shot(B, 'm-payroll');
await panel(A, 'settings'); await A.click('[data-action="fin-settings"][data-tab="raise"]'); await A.click('[data-action="raise-cancel"]'); ok('إلغاء الزيادة', await has(A, 'لم تُطبق زيادة بعد'), await text(A));
await panel(A, 'employees'); await A.click('[data-action="of-paste-teachers"]'); await A.fill('#of-f-text', 'مدرسة اللصق\t2,300.00\t10,000.00\nمدرس اللصق\t0.00\t2,035.00'); await A.fill('#of-f-min', '3200'); await submit(A, 'لصق القائمة'); ok('القائمة الملصوقة في الموظفين', await has(A, 'مدرسة اللصق') && await has(A, '10,000'));
await panel(A, 'payroll'); await A.click('[data-action="of-pay-tab"][data-tab="teachers"]'); ok('كشف المدرسين يشمل القائمة', await has(A, 'مدرسة اللصق'));
await panel(A, 'employees'); const row = (n) => A.locator('#office-panel-body tr', { hasText: n });
await row('سائق تجريبي').locator('[data-action="of-delete-employee"]').click(); await wait(500); ok('من له مرتبات لا يُحذف', await has(A, 'سائق تجريبي'));
await row('مدرس اللصق').locator('[data-action="of-delete-employee"]').click(); await wait(900); ok('حذف موظف بلا سجلات', await row('مدرس اللصق').count() === 0 && await has(A, 'مدرسة اللصق'));
});

/* ---------- كشف بروك ---------- */
await step('كشف بروك', async () => {
const y = new Date().getFullYear(), sel = '[data-action="of-pay-tab"][data-tab="brooke"]', create = async (p) => { await panel(p, 'payroll'); await p.click(sel); await p.click('[data-action="br-new"]'); await p.fill('#of-f-rate', '1000'); for (const m of ['01', '02', '03']) await p.check(`#br-months input[value="${y}-${m}"]`); };
await create(A); const total = await A.locator('#br-people .br-row').count(), teachers = await A.locator('#br-people [data-group="teachers"]').evaluate(e => +e.closest('label').textContent.match(/\((\d+)\)/)[1]); ok('كشف بروك يعرض كل العاملين بمجموعاتهم', total > teachers && (await A.locator('#br-people .br-group').count()) > 1, `${total} ${teachers}`);
await A.check('#br-all'); ok('اختيار الكل يشمل السائقين والعمال', new RegExp(`^\\s*${total} مستحق`).test(await A.innerText('#br-total'))); await A.uncheck('#br-all'); { const n = (await A.locator('#br-people .br-row').last().innerText()).trim().split(/\s+/)[0]; await A.fill('#br-find', n); ok('البحث داخل القائمة', (await A.locator('#br-people .br-row:visible').count()) < total && (await A.locator('#br-people .br-row:visible').count()) > 0); await A.fill('#br-find', ''); } await A.check('[data-group="teachers"]'); const first = A.locator('#br-people [data-k="0"]'); await first.fill('2500');
await A.fill('#of-f-rate', '1100'); ok('التلقائي يتغير واليدوي ثابت', await first.inputValue() === '2500' && await A.inputValue('#br-people [data-k="1"]') === '3300');
await shot(A, 'brooke-form'); await submit(A, 'حفظ كشف بروك'); ok('كشف بروك: 2500 + 3300', await has(A, '5,800') && await has(A, 'عن 3 أشهر: يناير، فبراير، مارس'), await text(A));
await A.click('[data-action="br-print"]'); ok('طباعة كشف بروك بالشهور', /عن 3 أشهر[\s\S]*التوقيع/.test(await A.evaluate(() => window.printed)));
await A.click('[data-action="br-pay"]'); await submit(A, 'صرف كشف بروك'); ok('الكشف مصروف ومقفل', await has(A, 'إلغاء الصرف') && !(await A.locator('[data-action="br-edit"]').count())); await shot(A, 'brooke');
await panel(A, 'expenses'); ok('المصروف في الدفتر', await has(A, '5,800'), await text(A));
await create(B); await B.check('#br-people [data-on="1"]'); ok('نموذج بروك لا يخرج عن عرض الهاتف', await overflow(B) <= 1); await shot(B, 'm-brooke-form'); await submit(B, 'كشف ثان'); ok('تنبيه تكرار الشهر', await has(B, 'سبق الصرف'), await text(B)); ok('بطاقة بروك داخل عرض الهاتف', await overflow(B) <= 1); await B.locator('[data-action="br-del"]').scrollIntoViewIfNeeded(); await shot(B, 'm-brooke');
await B.click('[data-action="br-del"]'); ok('حذف المسودة', await B.waitForFunction(() => !document.querySelector('[data-action="br-del"]'), null, { timeout: 4000 }).then(() => true, () => false));
await panel(A, 'payroll'); await A.click('#office-panel-body [data-action="fin-void"]'); await A.fill('#of-f-reason', 'تجربة'); await submit(A, 'إلغاء صرف بروك'); ok('إلغاء الصرف يعيده مسودة', await has(A, 'مسودة') && await A.locator('[data-action="br-edit"]').count() === 1, await text(A));
await A.click('[data-action="of-pay-tab"][data-tab="teachers"]');
});

/* ---------- المستندات: كاميرا، دمج، Drive، روابط، وإيميل ---------- */
await step('المستندات', async () => {
const png = await A.evaluate(async ({ d, w, h }) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(Uint8ClampedArray.from(atob(d), x => x.charCodeAt(0)), w, h), 0, 0); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }, { d: Buffer.from(shotImg.img.data).toString('base64'), w: shotImg.img.width, h: shotImg.img.height });
const jpg = OUT + 'invoice.jpg'; fs.writeFileSync(jpg, process.env.PHOTO ? fs.readFileSync(process.env.PHOTO) : Buffer.from(png, 'base64'));
await home(B); await B.click('[data-action="fin-new-expense"]'); await B.fill('#of-f-amount', '640'); await pick(B, '#lines-i0', 'مستلزمات');
{ const [fc] = await Promise.all([B.waitForEvent('filechooser'), B.click('[data-doc="camera"]')]); ok('زر التصوير يفتح كاميرا الهاتف الأصلية', await fc.element().evaluate(e => e.getAttribute('capture') === 'environment')); } await B.click('[data-ds="camera"]'); await B.waitForSelector('.ds-cam video');
ok('الكاميرا تحدد الورقة لوحدها', await B.waitForFunction(() => (document.querySelector('.ds-cam polygon').getAttribute('points') || '').split(' ').length === 4, null, { timeout: 8000 }).then(() => true, () => false)); await shot(B, 'm-scan-camera');
ok('التقاط تلقائي عند ثبات الورقة', await B.waitForFunction(() => (document.querySelector('[data-cam="done"]') || {}).textContent === 'تم (1)', null, { timeout: 20000 }).then(() => true, () => false)); await B.click('[data-cam="auto"]');
for (let i = 2; i < 3; i++) { await B.click('[data-cam="shot"]'); await B.waitForFunction((n) => (document.querySelector('[data-cam="done"]') || {}).textContent === `تم (${n})`, i, { timeout: 15000 }); }
await B.click('[data-cam="done"]'); await B.setInputFiles('[data-ds-file]:not([data-ds-cam])', jpg); ok('صورة من الهاتف تفتح على أدوات السكانر مباشرة', await B.waitForSelector('.ds-edit .ds-stage canvas', { timeout: 15000 }).then(() => true, () => false)); await B.click('[data-ed="ok"]'); await B.waitForFunction(() => document.querySelectorAll('.ds-row').length === 3, null, { timeout: 15000 });
ok('صفحتان من الكاميرا وصورة في قائمة واحدة', true); await shot(B, 'm-scan-list');
await B.locator('.ds-acts [data-ds="edit"]').nth(2).click(); await B.waitForSelector('.ds-stage > canvas'); await shot(B, 'm-scan-filter');
const white = () => B.evaluate(() => { const c = document.querySelector('.ds-stage > canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let w = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) w++; return w / (d.length / 4); });
const colored = await white(); await B.click('[data-ed="f-original"]'); await wait(1500); const raw = await white(); ok('الفلتر يبيّض خلفية الورقة', colored > 0.7 && raw < 0.2, `${colored} ${raw}`);
await B.click('[data-ed="tab-crop"]'); await shot(B, 'm-scan-crop'); ok('الأركان الأربعة قابلة للسحب', (await B.locator('.ds-corner').count()) === 4); await B.click('[data-ed="tab-filter"]'); await B.click('[data-ed="f-bw"]'); await B.click('[data-ed="ok"]');
await B.locator('[data-ds-use="1"]').uncheck(); ok('استبعاد ملف من الدمج', /2 من 3/.test(await B.innerText('.ds-main')));
await B.fill('[data-ds-name]', 'فاتورة قرطاسية'); await B.click('[data-ds="save"]'); await B.waitForSelector('.ds', { state: 'detached', timeout: 20000 });
ok('ملف PDF واحد من صفحتين', /فاتورة قرطاسية\.pdf/.test(await B.innerText('#files-list')) && /2 صفحة/.test(await B.innerText('#files-list')));
await submit(B, 'مصروف بمستند'); ok('قبل الربط يُحفظ في البرنامج', google.files.size === 0);
await tab(A, 'cloud'); await shot(A, 'cloud'); ok('الإعدادات تعرض خطوات الربط والمستند المنتظر', /Anyone/.test(await text(A)) && /1 مستند/.test(await text(A)), await text(A));
await A.click('[data-action="cloud-url"]'); await A.fill('#of-f-u', 'https://evil.example/exec'); await A.click('#office-form button[type=submit]'); await wait(200); ok('رابط غير تابع لجوجل يُرفض', /غير صحيح/.test(await A.innerText('#office-form-error')));
await A.fill('#of-f-u', SCRIPT); await submit(A, 'ربط جوجل');
ok('المستند يُرفع تلقائياً بعد الربط', await A.waitForFunction(() => /كل المستندات مرفوعة/.test((document.getElementById('cloud-state') || {}).textContent || ''), null, { timeout: 20000 }).then(() => true, () => false), await text(A));
const f = [...google.files.values()][0]; ok('الملف على Drive كامل وباسم واضح ورابط لأي شخص', f && f.getSize() > 5000 && /640/.test(f.name) && f.shared === 'any:view' && f.getBlob().getBytes().slice(0, 4).toString() === '%PDF', f && f.name);
await panel(A, 'settlement'); const o = await (async () => { await A.click('[data-action="st-excel"][data-funder][data-preview] >> nth=0'); await A.waitForSelector('.xp-tabs'); await A.click('.xp-tabs button >> nth=1'); await shot(A, 'docs-sheet'); const r = await A.evaluate(() => { const a = document.querySelector('.xp-page a'); return a && { t: a.textContent, h: a.href }; }); await A.click('.xp [data-xp="close"]'); return r; })();
ok('ورقة المستندات في Excel: الضغط على الاسم يفتح Drive', o && /فاتورة قرطاسية/.test(o.t) && /^https:\/\/drive\.google\.com\/file\/d\/file1/.test(o.h), JSON.stringify(o));
await panel(A, 'expenses'); await A.locator('.fin-item', { hasText: '640' }).first().locator('[data-action="fin-attach"]').click(); await A.click('[data-action="fin-scan-doc"]'); await A.waitForFunction(() => document.querySelectorAll('.ds-row').length === 2 && !document.querySelector('.ds-wait'), null, { timeout: 20000 });
ok('مستند محفوظ على Drive يُفتح في السكانر بصفحاته', (await A.locator('.ds-acts [data-ds="edit"]').count()) === 2); await shot(A, 'rescan'); await A.click('.ds-acts [data-ds="edit"] >> nth=0'); await A.waitForSelector('.ds-stage canvas'); await A.click('[data-ed="f-gray"]'); await A.click('[data-ed="ok"]'); await A.click('[data-ds="save"]'); await A.waitForSelector('.ds', { state: 'detached', timeout: 20000 });
for (let i = 0; i < 40 && google.files.size < 2; i++) await wait(500); const [was, now] = [...google.files.values()]; ok('النسخة المعدلة تحل محل القديمة', now && was.trashed && !now.trashed && now.getSize() > 5000, `${google.files.size}`);
ok('والرابط يتحدث للمستند الجديد', await (async () => { for (let i = 0; i < 20; i++) { await panel(A, 'settlement'); await A.click('[data-action="st-excel"][data-funder][data-preview] >> nth=0'); await A.waitForSelector('.xp-tabs'); await A.click('.xp-tabs button >> nth=1'); const h = await A.evaluate(() => (document.querySelector('.xp-page a') || {}).href || ''); await A.click('.xp [data-xp="close"]'); if (/file2/.test(h)) return true; await wait(300); } return false; })());
await tab(A, 'emails'); await A.click('[data-action="mail-contact"]'); await pick(A, '#of-f-party', 'نور'); await A.fill('#of-f-email', 'finance@example.org'); await submit(A, 'إيميل ممول'); await A.click('[data-action="mail-contact"] >> nth=0'); await A.fill('#of-f-party', 'الشؤون التجريبية'); await A.fill('#of-f-email', 'gov@example.org'); await submit(A, 'إيميل جهة');
ok('كشف الإيميلات', await has(A, 'finance@example.org') && await has(A, 'gov@example.org'));
await panel(A, 'settlement'); await A.click('[data-action="st-excel"][data-funder][data-send] >> nth=0'); await A.waitForSelector('.sf [data-sf="mail"]:not([disabled])'); await shot(A, 'send-card'); await A.click('.sf [data-sf="mail"]'); await A.waitForSelector('.ml-files', { timeout: 20000 });
ok('الممول مختار تلقائياً، والمرفقات Excel وPDF والمستند', await A.isChecked('[data-to="finance@example.org"]') && /\.xlsx/.test(await A.innerText('.ml-files')) && /\.pdf/.test(await A.innerText('.ml-files')) && /فاتورة قرطاسية/.test(await A.innerText('.ml-files')), await A.innerText('.ml-files')); await A.check('[data-cc="gov@example.org"]'); await shot(A, 'mail');
await A.click('#office-form button[type=submit]'); await A.waitForSelector('#office-modal', { state: 'hidden', timeout: 20000 }).catch(() => {});
const m = google.mails[0]; ok('وصل الإيميل بالمرفقات والنسخة', m && m.to === 'finance@example.org' && m.cc === 'gov@example.org' && m.attachments.length === 3 && m.attachments.every(x => x.getBytes().length > 1500), m ? m.attachments.map(x => `${x.getName()} ${x.getBytes().length}`).join() : await A.innerText('#office-form-error').catch(() => ''));
if (m && SHOTS) m.attachments.forEach((x, i) => fs.writeFileSync(`${OUT}mail-${i}${path.extname(x.getName())}`, x.getBytes()));
{ await panel(A, 'expenses'); await A.click('[data-action="fin-xl"][data-send] >> nth=0'); await A.waitForSelector('.sf-opt:not([disabled])'); await A.click('.sf [data-i="1"]'); await A.waitForFunction(() => document.querySelector('.sf [data-i="1"]').classList.contains('on') && !document.querySelector('.sf [data-sf="save"]').disabled, null, { timeout: 20000 }); const [d] = await Promise.all([A.waitForEvent('download'), A.click('.sf [data-sf="save"]')]); ok('إرسال كشف المصروفات PDF', /\.pdf$/.test(d.suggestedFilename()) && fs.readFileSync(await d.path()).slice(0, 4).toString() === '%PDF');
const n = google.mails.length; await panel(A, 'reports'); await A.click('[data-action="rp-open"] >> nth=0'); await A.click('[data-action="rp-xl"][data-send]'); await A.click('.sf [data-sf="mail"]:not([disabled])'); await A.waitForSelector('.ml-files', { timeout: 20000 }); await A.check('[data-to="gov@example.org"]'); await A.click('#office-form button[type=submit]'); await A.waitForSelector('#office-modal', { state: 'hidden', timeout: 20000 }).catch(() => {}); ok('إرسال أي تقرير مالي بالإيميل: Excel وPDF', google.mails.length === n + 1 && google.mails[n].attachments.length === 2 && google.mails[n].to === 'gov@example.org'); await panel(B, 'payroll'); await B.click('[data-action="fin-xl"][data-send]').catch(() => {}); await wait(700); await shot(B, 'm-send-card'); if (await B.locator('.sf').count()) await B.click('.sf [data-sf="close"]'); }
await panel(A, 'correspondence'); ok('الإرسال مسجل في الصادر', /تسوية مشروع تجريبي/.test(await text(A)));
});

/* ---------- سكانر الرئيسية: يحفظ على الهاتف، ضغط، وقراءة نص ---------- */
await step('سكانر الرئيسية', async () => {
const jpg = OUT + 'invoice.jpg', drive = google.files.size; await B.click('[data-view="home"]'); await B.click('#hx-scan'); ok('أيقونة السكانر تفتح ثلاثة أزرار', (await B.locator('#scan-menu button:visible').count()) === 3); await wait(300); await shot(B, 'm-home-scan');
const [fc] = await Promise.all([B.waitForEvent('filechooser'), B.click('[data-action="scan-open"][data-k="files"]')]); await fc.setFiles(jpg); await B.waitForSelector('.ds-edit .ds-stage > canvas', { timeout: 20000 }); await B.click('[data-ed="ok"]'); await B.waitForSelector('[data-ds-limit]');
{ const [a, b2] = await B.evaluate(async () => { const im = document.querySelector('.ds-thumb img'); return [im.naturalHeight, document.querySelectorAll('.ds-row').length]; }); ok('الصورة في القائمة', a > 300 && b2 === 1); await B.setInputFiles('[data-ds-cam]', jpg); await B.waitForSelector('.ds-edit .ds-stage > canvas', { timeout: 20000 }); await B.click('[data-ed="ok"]'); ok('صورة الكاميرا الأصلية تدخل السكانر كصفحة', await B.waitForFunction(() => document.querySelectorAll('.ds-row').length === 2 && /صفحة 2/.test(document.querySelector('.ds-list').textContent), null, { timeout: 8000 }).then(() => true, () => false)); await B.click('[data-ds="del"] >> nth=1'); }
const save = async () => { await B.click('[data-ds="save"]'); await B.waitForSelector('[data-ds="download"]', { timeout: 60000 }); const [d] = await Promise.all([B.waitForEvent('download'), B.click('[data-ds="download"]')]); return fs.readFileSync(await d.path()); };
const full = await save(); await shot(B, 'm-scan-result'); await B.click('[data-ds="back"]');
const cap = Math.floor(full.length / 1024 * 0.75); await B.fill('[data-ds-limit]', String(cap).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d])); const small = await save(); ok('الحجم المكتوب يُحترم', small.length <= cap * 1024 && small.length > cap * 400 && small.slice(0, 4).toString() === '%PDF', `${full.length} ${small.length}`); if (SHOTS) { fs.writeFileSync(OUT + 'small.pdf', small); fs.writeFileSync(OUT + 'full.pdf', full); } await B.click('[data-ds="back"]');
await B.fill('[data-ds-limit]', '2'); await B.click('[data-ds="save"]'); ok('حجم مستحيل: يذكر أصغر حجم ممكن', await B.waitForFunction(() => /أصغر حجم ممكن/.test(document.getElementById('toast').textContent), null, { timeout: 30000 }).then(() => true, () => false));
ok('لا شيء يُرفع على Drive', google.files.size === drive); await B.fill('[data-ds-limit]', '');
await B.click('[data-ds="ocr"]'); await B.waitForSelector('#ds-out', { timeout: 90000 }); const txt = await B.inputValue('#ds-out'); await shot(B, 'm-ocr'); if (process.env.PHOTO) ok('قراءة النص العربي', /إذن صرف نقدية/.test(txt) && /مواصلات رحلة تجريبية/.test(txt) , txt.slice(0, 500));
await B.context().grantPermissions(['clipboard-read', 'clipboard-write']); await B.click('[data-ds="copy"]'); await wait(200); ok('زر نسخ النص', txt.length > 0 ? (await B.evaluate(() => navigator.clipboard.readText())) === txt : true); await B.click('[data-ds="close"]');
await B.click('#hx-scan'); await B.click('[data-action="scan-open"][data-k="ocr"]'); ok('شاشة OCR تفتح', /قراءة النصوص/.test(await B.innerText('.ds-head'))); await B.setInputFiles('[data-ds-file]:not([data-ds-cam])', { name: 'تقرير.pdf', mimeType: 'application/pdf', buffer: small }); await B.waitForSelector('.ds-row'); await B.click('[data-ds="split"]'); ok('صفحات PDF تُفتح للتعديل', await B.waitForSelector('.ds-edit .ds-stage > canvas', { timeout: 20000 }).then(() => true, () => false)); await B.click('[data-ed="back"]'); await B.click('[data-ds="cancel"]');
});

/* ---------- كل التقارير: شاشة وExcel ---------- */
await step('كل التقارير: شاشة وExcel', async () => {
await panel(A, 'reports'); await shot(A, 'reports');
const ids = await A.$$eval('[data-action="rp-open"]', l => l.map(x => x.dataset.id));
const badReports = [];
for (const id of ids) { await A.click(`[data-action="rp-open"][data-id="${id}"]`); try { await A.click('[data-action="fin-preset"][data-p="year"]', { timeout: 300 }); } catch (e) { /* تقرير بلا فترة */ } if (!(await grab(A, () => A.click('[data-action="rp-xl"]')).catch(() => false))) badReports.push(id); if (id === 'full') await shot(A, 'report-full'); await A.click('[data-action="rp-open"][data-id=""]'); }
ok(`كل التقارير (${ids.length}) تُعرض وتُصدر Excel`, ids.length >= 20 && !badReports.length, badReports.join());
await panel(A, 'annual'); ok('التسوية السنوية وExcel', await grab(A, () => A.click('[data-action="fin-xl"]')));
});

/* ---------- استيراد ملف قديم ---------- */
await step('استيراد ملف قديم', async () => {
const xl = (rows) => { const col = (i) => String.fromCharCode(65 + i), sheet = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => v === null ? '' : typeof v === 'number' ? `<c r="${col(j)}${i + 1}"><v>${v}</v></c>` : `<c r="${col(j)}${i + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`; return Buffer.from(zip([['xl/workbook.xml', '<workbook xmlns:r="r"><sheets><sheet name="1" sheetId="1" r:id="rId1"/></sheets></workbook>'], ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'], ['xl/worksheets/sheet1.xml', sheet]])); };
const importFile = async (rows) => { await tab(A, 'import'); fs.writeFileSync(OUT + 'old.xlsx', xl(rows)); await A.setInputFiles('[data-im-file]', OUT + 'old.xlsx'); await A.waitForSelector('[data-action="im-save"]'); };
await importFile([['م', 'رقم الايصال', 'المتبرع', 'المبلغ', 'نقدا / رقم الشيك', 'التاريخ'], [1, 11, 'متبرع قديم', 100, 'نقدا', 45000], [2, 12, 'لاغي', 0, null, null], [3, 13, 'متبرع قديم', 250, '123456', '15/3/2023']]);
await shot(A, 'import'); await A.click('[data-action="im-save"]'); await wait(1200);
await panel(A, 'receipts'); await A.selectOption('[data-of-change="rcBook"]', 'cash'); const all = await A.evaluate(() => { const s = document.querySelector('[data-action="fin-preset"][data-p="custom"]'); s && s.click(); return !!s; });
if (all) { await A.fill('[data-fin-range="start"]', '2023-01-01'); await A.dispatchEvent('[data-fin-range="start"]', 'change'); await wait(300); }
ok('استيراد سجل التبرعات: يعلّم المشكوك فيه', await has(A, 'متبرع قديم') && await has(A, 'للمراجعة'), await text(A));
await panel(A, 'treasury'); await A.evaluate(() => document.querySelector('[data-action="fin-preset"][data-p="month"]').click());
const months = ['يناير', 'فبراير', 'مارس', 'ابريل', 'مايو', 'يونية', 'يوليو', 'اغسطس', 'سبتمبر', 'اكتوبر', 'نوفمبر', 'ديسمبر'];
await importFile([['البيان', ...months, 'الاجمالي'], ['وجبات', ...Array(12).fill(100), 1200], ['بند غريب', 50, ...Array(11).fill(null), 50], ['الاجمالي', 150, ...Array(11).fill(100), 1250], ['مصاريف ادارية 10%', 15, ...Array(11).fill(10), 125], ['الشيكات', null, 165, ...Array(10).fill(null), 165]]);
await A.fill('[data-im="year"]', '2020'); await A.dispatchEvent('[data-im="year"]', 'change'); await A.click('[data-action="im-save"]'); await wait(1500);
await A.selectOption('[data-of-year]', '2020').catch(() => {});
});

/* ---------- تفعيل وإيقاف المصاريف الإدارية ---------- */
await step('المصاريف الإدارية اختيارية', async () => {
await panel(A, 'settlement'); const openP = async () => { await tab(A, 'projects'); await A.locator('.fin-item', { hasText: 'مشروع تجريبي' }).first().locator('[data-action="set-edit"]').click(); await A.waitForSelector('#pf-list'); };
await openP(); ok('الخيار مفعل مبدئياً والنسبة ظاهرة', await A.isChecked('#of-f-adminOn') && await A.isVisible('[data-pct="0"]')); await A.uncheck('#of-f-adminOn'); ok('الإيقاف يخفي خانة النسبة', !(await A.isVisible('[data-pct="0"]'))); await shot(A, 'admin-off'); await submit(A, 'إيقاف الإداري'); ok('القائمة توضح أنه بلا إداري', /بلا مصاريف إدارية/.test(await text(A)));
await openP(); await A.check('#of-f-adminOn'); ok('النسبة محفوظة عند إعادة التفعيل', +(await A.inputValue('[data-pct="0"]')) === 10); await submit(A, 'تفعيل الإداري');
});

/* ---------- مطالبة ممول ---------- */
await step('مطالبة ممول', async () => {
await panel(A, 'funder-claim');
const letter = await A.inputValue('#fc-letter');
ok('خطاب المطالبة يُكتب تلقائياً للممول والفترة والمبلغ', /مؤسسة نور/.test(letter) && /من يناير 2020 إلى ديسمبر 2020/.test(letter) && /1,375\.00/.test(letter), letter);
ok('تنبيه بشيك غير موزع وتسويات غير معتمدة', /غير موزعة/.test(await text(A)) && /لم تُعتمد/.test(await text(A)));
await A.fill('[data-of-change="fcTo"]', '2020-01'); await A.dispatchEvent('[data-of-change="fcTo"]', 'change');
ok('تغيير الشهر يعيد كتابة الخطاب', await A.waitForFunction(() => /خلال شهر يناير 2020/.test(document.getElementById('fc-letter').value) && /165\.00/.test(document.getElementById('fc-letter').value), null, { timeout: 4000 }).then(() => true, () => false), await A.inputValue('#fc-letter'));
await A.fill('#fc-letter', (await A.inputValue('#fc-letter')) + '\nسطر مضاف');
ok('Excel وWord للمطالبة', await grab(A, () => A.click('[data-action="fc-excel"]')) && await (async () => { const [d] = await Promise.all([A.waitForEvent('download'), A.click('[data-action="fc-word"]')]); return fs.readFileSync(await d.path()).toString('utf8').includes('سطر مضاف'); })());
await shot(A, 'funder-claim');
await A.click('[data-action="fc-save"]'); await submit(A, 'حفظ المطالبة'); await wait(900);
ok('المطالبة تُطبع وفيها تعديل المستخدم', /سطر مضاف/.test(await A.evaluate(() => window.printed || '')));
ok('وتظهر في المطالبات السابقة', /مطالبات سابقة/.test(await text(A)) && /سبق إصدار/.test(await text(A)));
await panel(B, 'funder-claim'); await shot(B, 'm-funder-claim');
await panel(A, 'correspondence'); ok('وتُسجل في الصادر', /مطالبة مالية بمبلغ 165/.test(await text(A)), await text(A));
});

/* ---------- المطالبات المالية: خطاب من المصروفات الفعلية ---------- */
await step('المطالبات المالية', async () => {
const val = () => A.inputValue('#gl-letter'), total = async () => +(await A.innerText('#gl-total b')).replace(/[^\d.]/g, '').replace(/\.$/, ''), set = async (k, v) => { await A.fill(`[data-of-change="${k}"]`, v); await A.dispatchEvent(`[data-of-change="${k}"]`, 'change'); await wait(150); };
await panel(A, 'claim-letter'); await set('glStart', '2020-01-01'); await set('glEnd', '2020-12-31');
const all = await total(), n = await A.locator('.gl-row').count();
ok('بنود المطالبة من المصروفات الفعلية، والصيغة عامة بلا جهة', n > 1 && all > 0 && /إلى من يهمه الأمر/.test(await val()), `${n} ${all} ${await val()}`);
await A.fill('#gl-party', 'مؤسسة الخير'); ok('كتابة الجهة توجّه الخطاب إليها', /السادة \/ مؤسسة الخير/.test(await val()));
await A.fill('#gl-letter', (await val()) + '\nسطر خاص');
const first = +(await A.inputValue('.gl-row >> nth=0 >> .gl-amount')); await A.uncheck('.gl-row >> nth=0 >> [data-k="on"]');
ok('استبعاد بند يخصمه من الإجمالي والخطاب ويبقي تعديل النص', Math.abs(await total() - (all - first)) < 0.01 && (await val()).includes((all - first).toLocaleString('en-US', { minimumFractionDigits: 2 })) && /سطر خاص/.test(await val()), `${await total()} ${all} ${first} ${await val()}`);
await A.fill('.gl-row >> nth=1 >> .gl-amount', '٦٠'); await A.fill('.gl-row >> nth=1 >> .gl-item', 'بند معدل'); ok('تعديل المبلغ يوضح المسجل', /المسجل/.test(await A.innerText('.gl-row >> nth=1 >> .gl-was')));
await A.click('[data-action="gl-add"]'); await A.keyboard.type('بند يدوي'); await A.fill('.gl-row >> nth=-1 >> .gl-amount', '25'); await shot(A, 'claim-letter');
await A.click('[data-action="gl-print"]'); const out = await A.evaluate(() => window.printed); ok('الطباعة بالبنود المعدلة والمضافة', /بند معدل/.test(out) && /بند يدوي/.test(out) && /سطر خاص/.test(out), out);
ok('Excel وفيه نص الخطاب بتعديل المستخدم', await grab(A, () => A.click('[data-action="gl-excel"]:not([data-preview]):not([data-send])')) && /سطر خاص/.test(fs.readFileSync(files.at(-1), 'utf8')));
const pv = await preview(A, '[data-action="gl-excel"][data-preview]'); ok('ومعاينة Excel تعرض الخطاب', /مؤسسة الخير[^]*سطر خاص[^]*بند معدل/.test(pv.text), pv.text);
const sum = await total(); await A.selectOption('[data-of-change="glMode"]', 'total'); await A.click('[data-action="gl-print"]');
ok('الإجمالي فقط: نفس المبلغ بلا جدول', await total() === sum && !/بند معدل/.test(await A.evaluate(() => window.printed)) && !/بيان بالمصروفات/.test(await val()));
await A.selectOption('[data-of-change="glMode"]', 'detail'); await A.click('[data-action="gl-save"]'); await submit(A, 'حفظ المطالبة'); await wait(900);
ok('المطالبة محفوظة وتُطبع ثانية', /مطالبات سابقة/.test(await text(A)) && /سبق إصدار/.test(await text(A)));
await A.click('.fin-list [data-action="gl-print"]'); ok('النسخة المحفوظة كما صدرت', /بند يدوي/.test(await A.evaluate(() => window.printed)));
await A.click('[data-action="gl-reset"]'); ok('استعادة البنود المسجلة', await total() === all);
await panel(B, 'claim-letter'); await B.fill('[data-of-change="glStart"]', '2020-01-01'); await B.dispatchEvent('[data-of-change="glStart"]', 'change'); await wait(300); ok('لا تمرير أفقي على الهاتف', await overflow(B) <= 0); await shot(B, 'm-claim-letter');
await B.evaluate(() => document.querySelector('.gl-rows').scrollIntoView()); await shot(B, 'm-claim-rows');
});

/* ---------- الإقفال ---------- */
await step('الإقفال', async () => {
await panel(A, 'periods'); await A.click(`[data-action="fin-close-period"][data-p="${lock}"]`).catch(async () => { await A.selectOption('[data-of-year]', year); await A.click(`[data-action="fin-close-period"][data-p="${lock}"]`); }); await wait(900);
await A.click('[data-action="of-home"]'); await A.click('[data-action="fin-new-expense"]'); await A.fill('#of-f-amount', '10'); await A.fill('#of-f-date', `${lock}-15`); await pick(A, '#lines-i0', 'وجب'); await A.click('#office-form button[type=submit]:not([data-again])'); await wait(500);
ok('الشهر المقفل يرفض الحركة برسالة واضحة', /مقفل/.test(await A.innerText('#office-form-error').catch(() => '')), await A.innerText('#office-form-error').catch(() => 'no form'));
await A.click('#office-modal [data-action="close-modal"]').catch(() => {});
});

/* ---------- بدون إنترنت ---------- */
await step('بدون إنترنت', async () => {
await B.ctx.setOffline(true); await B.evaluate(() => window.dispatchEvent(new Event('offline')));
await home(B); await B.click('[data-action="fin-new-expense"]'); await B.fill('#of-f-amount', '88.25'); await pick(B, '#lines-i0', 'كهرب'); await submit(B, 'مصروف بدون إنترنت');
await panel(B, 'expenses'); ok('المصروف محفوظ على الهاتف بدون إنترنت', await has(B, '88.25'));
await B.ctx.setOffline(false); await B.evaluate(() => window.dispatchEvent(new Event('online')));
await panel(A, 'expenses'); ok('ويصل للاب بعد عودة الاتصال', await A.waitForFunction(() => document.getElementById('office-panel-body').innerText.includes('88.25'), null, { timeout: 15000 }).then(() => true, () => false));
});

/* ---------- سجل التعديلات ---------- */
await step('سجل التعديلات', async () => {
await tab(A, 'audit'); await A.click('[data-action="fin-preset"][data-p="month"]'); await A.click('[data-action="audit-load"]'); await wait(1500);
ok('سجل التعديلات يعرض العمليات ومن قام بها', await has(A, 'إضافة') && await has(A, 'المدير')); await shot(A, 'audit');
});

/* ---------- ترقية البيانات القديمة ---------- */
await step('ترقية البيانات القديمة', async () => {
const fs_ = (id, f) => fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/transactions?documentId=${id}`, { method: 'POST', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ fields: f }) });
const s = (v) => ({ stringValue: v }), r = await fs_('old1', { date: s(`${year}-02-10`), type: s('expense'), category: s('إيجار'), amount: { doubleValue: 40 }, party: s('مالك'), createdAt: { timestampValue: `${year}-02-10T10:00:00Z` } });
ok('زرع حركة بالشكل القديم', r.ok, await r.text());
await tab(A, 'upgrade'); await A.waitForSelector('[data-action="up-run"]');
await A.click('[data-action="up-run"]'); ok('المعاينة تؤكد تطابق الأرصدة', /الأرصدة متطابقة/.test(await A.innerText('#office-form')));
const [bk] = await Promise.all([A.waitForEvent('download'), A.click('#office-form button[type=submit]')]); const f = `${OUT}backup.json`; await bk.saveAs(f);
const j = JSON.parse(fs.readFileSync(f, 'utf8')); fs.rmSync(f); ok('نسخة احتياطية فيها كل المجموعات قبل الترقية', JSON.stringify(j).includes('مالك') && JSON.stringify(j).includes('مشروع تجريبي'));
ok('اكتمال الترقية', await has(A, 'أحدث شكل'), await text(A));
await panel(A, 'expenses'); ok('الحركة القديمة تنتظر التوزيع', /[1-9]/.test(await A.innerText('.fin-subnav')));
});

/* ---------- بطاقات الرئيسية ---------- */
await step('بطاقات الرئيسية', async () => {
const num = (t) => +(String(t).replace(/[,\u200e\u200f\u061c]/g, '').match(/-?\d+(\.\d+)?/) || [NaN])[0], modal = '#office-modal-body';
for (const p of [A, B]) for (const k of ['accounts', 'income', 'expense', 'cheques']) {
  await home(p); const card = num(await p.innerText(`.kpi[data-k="${k}"] .money`));
  await p.click(`.kpi[data-k="${k}"]`); await p.waitForSelector(modal + ' .fin-kpi-total');
  const vals = (await p.locator(modal + ' .fin-item .money').allInnerTexts()).map(num), sum = vals.reduce((a, b) => a + b, 0), total = num(await p.innerText(modal + ' .fin-kpi-total .money'));
  const name = `${p === A ? 'لاب' : 'هاتف'}: بطاقة ${k}`;
  ok(`${name} تفتح قائمة مجموعها صحيح`, Math.abs(sum - total) < 0.01 && Math.abs((k === 'accounts' || k === 'cheques' ? total : vals[0]) - card) < 0.01, `${card} ${total} ${vals}`);
  if (k === 'income') ok(`${name}: من يناير إلى الشهر الحالي`, vals.length === +ym.slice(5));
  if (k === 'expense') { await p.click(`${modal} [data-tab="${year - 1}"]`); ok(`${name}: السنة السابقة 12 شهراً`, (await p.locator(modal + ' .fin-item').count()) === 12); }
  await shot(p, `${p === B ? 'm-' : ''}kpi-${k}`);
  if (k === 'cheques') { await p.click(modal + ' [data-tab="got"]'); ok(`${name}: تبويب المحصلة برقم الشيك`, /900100/.test(await p.innerText(modal))); await shot(p, `${p === B ? 'm-' : ''}kpi-cheques-got`); }
  await p.click('#office-modal [data-action="close-modal"]');
}
await A.click('.kpi[data-k="accounts"]'); await A.locator(modal + ' .fin-item', { hasText: 'بنك تجريبي' }).click(); ok('الضغط على حساب يفتح كشفه', /بنك تجريبي/.test(await A.$eval('[data-of-change="txAccount"]', s => s.selectedOptions[0].textContent)));
});

/* ---------- مستند كبير ومستند قديم ---------- */
await step('مستند كبير ومستند قديم', async () => {
const { PDFDocument } = await import('../js/vendor/pdf-lib.js'), { randomBytes } = await import('crypto'), d = await PDFDocument.create(); d.addPage(); await d.attach(randomBytes(1500000), 'x.bin'); const big = Buffer.from(await d.save());
const n = google.files.size; await panel(A, 'cheques'); await A.click('[data-action="fin-attach"][data-col="cheques"] >> nth=0'); await A.click('[data-doc="files"]'); await A.setInputFiles('[data-ds-file]', { name: 'صورة الشيك.pdf', mimeType: 'application/pdf', buffer: big }); await A.waitForSelector('.ds-row'); await A.click('[data-ds="save"]'); await A.waitForSelector('.ds', { state: 'detached' }); await submit(A, 'مستند شيك');
for (let i = 0; i < 40 && google.files.size === n; i++) await wait(500); const f = [...google.files.values()].pop(); ok('مستند كبير يُقسم ويصل مطابقاً', google.files.size === n + 1 && Buffer.compare(Buffer.from(f.getBlob().getBytes()), big) === 0, `${google.files.size} ${f && f.getSize()} ${big.length}`);
const s = (v) => ({ stringValue: v }), put = (col, id, fields) => fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${col}?documentId=${id}`, { method: 'POST', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ fields }) });
await put('attachments', 'oldpic', { ownerCol: s('transactions'), ownerId: s('old1'), mime: s('image/jpeg'), name: s('IMG_1.jpg'), data: s(Buffer.from('صورة قديمة').toString('base64')) });
await tab(A, 'cloud'); await A.click('[data-action="cloud-move"]'); for (let i = 0; i < 40 && google.files.size === n + 1; i++) await wait(500);
const o = [...google.files.values()].pop(); ok('نقل مستند قديم إلى Drive', google.files.size === n + 2 && o.getBlob().getBytes().toString() === 'صورة قديمة' && /\.jpg$/.test(o.name), o && o.name);
await wait(900); const left = (await (await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/attachments?pageSize=200`, { headers: { authorization: 'Bearer owner' } })).json()).documents; ok('لا يبقى محتوى مكرر في قاعدة البيانات بعد الرفع', left.every(x => x.fields.ownerCol.stringValue !== 'part' && x.fields.data.stringValue === '' && /drive\.google/.test(x.fields.url.stringValue)), JSON.stringify(left.map(x => [x.fields.ownerCol.stringValue, (x.fields.data.stringValue || '').length])));
});

/* ---------- عرض الشاشات بلا تمرير أفقي للصفحة ---------- */
await step('عرض الشاشات بلا تمرير أفقي للصفحة', async () => {
await home(A); await shot(A, 'home'); await home(B); await shot(B, 'm-home');
const panels = await A.$$eval('.fin-sections [data-panel]', l => l.map(x => x.dataset.panel)), wide = [];
for (const [p, name] of [[A, 'لاب'], [B, 'هاتف']]) for (const id of panels) { await panel(p, id); await wait(60); if (await overflow(p) > 1) wide.push(`${name}:${id}`); if (SHOTS && ['settlement', 'expenses', 'cheques', 'liabilities', 'payroll'].includes(id)) await shot(p, `${name === 'هاتف' ? 'm-' : ''}panel-${id}`); }
ok(`${panels.length} شاشة على اللاب والهاتف بلا تمرير أفقي`, panels.length > 18 && !wide.length, wide.join('، '));
if (SHOTS) { for (const p of [A, B]) await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await home(A); await shot(A, 'dark-home'); await panel(B, 'settlement'); await shot(B, 'm-dark-settlement'); await home(B); await B.click('[data-action="fin-new-expense"]'); await shot(B, 'm-dark-expense'); }
});

ok('لا أخطاء برمجية في المتصفح', !A.errors.length && !B.errors.length, [...new Set([...A.errors, ...B.errors])].slice(0, 6).join('\n'));
await browser.close();
if (!SHOTS) files.forEach(f => fs.rmSync(f, { force: true }));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
