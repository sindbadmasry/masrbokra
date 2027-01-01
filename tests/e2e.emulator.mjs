// اختبار شامل للتطبيق على Firebase Emulator (دخول، حضور، بدون إنترنت، إجازات لحظية): npm run test:e2e
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs'; import path from 'path';
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = process.env.OUT_DIR || '/tmp/';
const BASE = 'http://localhost:5555';
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };
const CONFIG = `export const firebaseConfig = { apiKey: "demo-key", authDomain: "demo-masrbokra.firebaseapp.com", projectId: "demo-masrbokra", appId: "demo" };
export const USERNAME_DOMAIN = "masrbokra.app";`;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(cond ? 'ok  ' : 'FAIL', name, extra); };

const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] });
async function newApp(label) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.errors = []; p.logs = []; p.on('console', m => p.logs.push(m.type()+': '+m.text())); p.on('requestfailed', r => p.logs.push('REQFAIL '+r.url()+' '+r.failure().errorText));
  p.on('pageerror', e => p.errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|net::|Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
  p.on('dialog', d => d.accept());
  await p.route(BASE + '/**', r => {
    const pth = decodeURIComponent(new URL(r.request().url()).pathname);
    if (pth.endsWith('/js/firebase-config.js')) return r.fulfill({ status: 200, contentType: 'application/javascript', body: CONFIG });
    const f = path.join(ROOT, pth === '/' ? 'index.html' : pth);
    if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
    r.fulfill({ status: 200, contentType: types[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  await p.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
  await p.route(/fonts\.googleapis|fonts\.gstatic|cdnjs/, r => r.fulfill({ status: 200, body: '' }));
  await p.goto(BASE + '/index.html?emulator=1');
  p.ctx = ctx; p.label = label;
  return p;
}
const toastText = async (p) => (await p.textContent('#toast')).trim();
// الإجازات صارت داخل "الإدارية"، والتقرير الشامل تبويب داخل "التقارير"
const openLeaves = async (p) => { await p.click('.nav-item[data-view="office"]'); await p.click('.office-tile[data-view="leaves"]'); };
const wait = (ms) => new Promise(r => setTimeout(r, ms));

/* ---------- المدير: الإعداد لأول مرة ---------- */
const A = await newApp('admin');
await A.waitForSelector('#setup-link:not(.hidden)', { timeout: 15000 });
ok('زر الإعداد الأول يظهر قبل الإعداد', true);
await A.click('#setup-link');
await A.fill('#setup-name', 'المدير');
await A.fill('#setup-username', 'admin');
await A.fill('#setup-password', 'secret1');
await A.click('#setup-form button[type=submit]');
await A.waitForSelector('#app-content', { state: 'visible', timeout: 15000 });
ok('تم إنشاء المدير والدخول', (await A.textContent('#display-role')).includes('المدير'));
ok('تبويب الإدارة ظاهر للمدير', await A.isVisible('#nav-admin'));
ok('القائمة 4 أقسام للمدير', (await A.locator('.nav-item:visible').count()) === 4);

/* ---------- الطلاب ---------- */
await A.click('[data-view="admin"]');
await A.click('[data-action="new-student"]', { timeout: 5000 });
await A.fill('#se-id', '1'); await A.fill('#se-name', 'أحمد علي'); await A.fill('#se-phone', '01012345678');
await A.click('[data-action="save-student"]');
await A.waitForSelector('#se-id', { state: 'hidden', timeout: 10000 }).catch(() => {});
await wait(300);
const csvPath = OUT + 'students.csv';
fs.writeFileSync(csvPath, '﻿الكود,الاسم,الفترة,التصنيف\n2,سارة,مسائي,كادر\n3,علي,صباحي,طالب\n');
const [chooser] = await Promise.all([A.waitForEvent('filechooser'), A.click('[data-action="import-students"]')]);
await chooser.setFiles(csvPath);
await wait(1500);
ok('إضافة واستيراد الطلاب', (await A.textContent('#admin-students-count')).trim() === '3 طالب', await A.textContent('#admin-students-count'));

/* ---------- مستخدم مدرس ---------- */
await A.click('[data-tab="users"]');
await A.click('[data-action="new-user"]');
await A.fill('#ue-name', 'محمد'); await A.fill('#ue-username', 'mohamed'); await A.fill('#ue-password', 'teach1'); await A.fill('#ue-balance', '15');
await A.click('[data-action="save-user"]');
await A.waitForFunction(() => document.querySelectorAll('#table-admin-users tbody tr').length === 2, null, { timeout: 15000 }).catch(() => {});
ok('إنشاء حساب مدرس بدون خروج المدير', (await A.locator('#table-admin-users tbody tr').count()) === 2 && (await A.textContent('#display-name')) === 'المدير');

/* ---------- الرئيسية: لوحة البصمة ---------- */
await A.click('[data-view="home"]');
ok('الرئيسية: واجهة بنفسجية وعليها أزرار حضور الأولاد والأداء اليومي', await A.isVisible('#home-hero') && await A.isVisible('.hx-tab[data-action="open-attendance"]') && await A.isVisible('.hx-tab[data-action="open-performance"]') && await A.evaluate(() => document.body.classList.contains('home-hero')));
ok('البصمة في وسط الرئيسية وزر «بياناتي» تحتها', await A.isVisible('#fp-btn') && await A.isVisible('#my-info-btn'));
ok('مؤشر حالة البصمة أعلى الواجهة', /البصمة غير مفعّلة|لم تسجّل/.test(await A.textContent('#hx-status-text')), await A.textContent('#hx-status-text'));
ok('نموذج الحضور مخفي حتى الضغط على «حضور الأولاد»', !(await A.isVisible('#att-student-ids')));

/* ---------- تسجيل الحضور (متصل) ---------- */
await A.click('[data-action="open-attendance"]');
await A.fill('#search-student-name', 'سار');
await A.click('[data-action="pick-student"]');
await A.fill('#att-student-ids', (await A.inputValue('#att-student-ids')) + ' 1');
await A.click('#prog-chips .chip >> nth=0');
await A.click('[data-action="submit-attendance"]');
await wait(1700);
ok('حفظ الحضور على الخادم', /بنجاح/.test(await toastText(A)), await toastText(A));
ok('نافذة حضور الأولاد تُغلق بعد الإرسال', !(await A.isVisible('#attendance-modal')));
await A.click('[data-view="reports"]');
ok('الواجهة البنفسجية للرئيسية فقط', !(await A.evaluate(() => document.body.classList.contains('home-hero'))) && !(await A.isVisible('#home-hero')));
await wait(600);
ok('التقرير يتحدث لحظياً', (await A.textContent('#visible-student-count')).includes('2'), await A.textContent('#visible-student-count'));

/* ---------- بدون إنترنت ---------- */
await A.ctx.setOffline(true);
await A.evaluate(() => window.dispatchEvent(new Event('offline')));
await A.click('[data-view="home"]');
await A.click('[data-action="open-attendance"]');
await A.fill('#att-student-ids', '3');
await A.click('#prog-chips .chip >> nth=1');
await A.click('[data-action="submit-attendance"]');
await wait(1900);
ok('بدون إنترنت: يحفظ على الجهاز', /على الجهاز/.test(await toastText(A)), await toastText(A));
await A.click('[data-view="home"]');
ok('سطر التحديث على الواجهة يوضح العمل بدون إنترنت', /بدون إنترنت/.test(await A.textContent('#hx-updated-text')), await A.textContent('#hx-updated-text'));
ok('شريط حالة الاتصال يظهر العمليات المعلقة', /بانتظار الرفع/.test(await A.textContent('#offline-banner')), await A.textContent('#offline-banner'));
await A.click('[data-view="reports"]'); await wait(500);
ok('بدون إنترنت: البيانات المحلية تظهر في التقارير فوراً', (await A.textContent('#visible-student-count')).includes('3'), await A.textContent('#visible-student-count'));
await A.screenshot({ path: OUT + 'e2e-offline.png' });

await A.ctx.setOffline(false);
await A.evaluate(() => window.dispatchEvent(new Event('online')));
await A.waitForFunction(() => document.getElementById('offline-banner').classList.contains('hidden'), null, { timeout: 30000 }).catch(() => {});
ok('عند عودة الاتصال تُرفع العمليات تلقائياً', await A.evaluate(() => document.getElementById('offline-banner').classList.contains('hidden')), await A.textContent('#offline-banner'));

/* ---------- المدرس في جهاز آخر ---------- */
const T = await newApp('teacher');
await T.waitForSelector('#login-form', { state: 'visible' });
ok('زر الإعداد يختفي بعد الإعداد', await T.locator('#setup-link.hidden').count() === 1);
await T.fill('#user-input', 'mohamed'); await T.fill('#pass-input', 'teach1'); await T.press('#pass-input', 'Enter');
await T.waitForSelector('#app-content', { state: 'visible', timeout: 15000 });
ok('دخول المدرس', (await T.textContent('#display-role')).includes('مدرس'));
ok('المدرس لا يرى الإدارة', !(await T.isVisible('#nav-admin')));
ok('المدرس لا يرى تبويب التقرير الشامل', !(await T.isVisible('#tab-btn-general')));
ok('القائمة 3 أقسام للمدرس', (await T.locator('.nav-item:visible').count()) === 3);
await T.click('[data-view="reports"]'); await wait(800);
ok('المدرس يرى الحضور الذي سجله المدير (بما فيه المرفوع بعد عودة الاتصال)', (await T.textContent('#visible-student-count')).includes('3'), await T.textContent('#visible-student-count'));

/* ---------- الإجازات لحظياً ---------- */
await openLeaves(T);
await T.click('#teacher-leave-btn');
await T.fill('#req-leave-date', `${new Date().getFullYear()}-12-20`); // نفس السنة: الرصيد سنوي
await T.click('[data-action="submit-leave-request"]');
await wait(1500);
await A.waitForFunction(() => document.getElementById('header-pending-count').textContent.trim() === '1', null, { timeout: 10000 }).catch(() => {});
ok('المدير يستلم الطلب لحظياً', (await A.textContent('#header-pending-count')).trim() === '1', await A.textContent('#header-pending-count'));
await openLeaves(A);
await A.click('[data-action="manage-leave"][data-status="Approved"]');
await T.waitForFunction(() => document.querySelector('#table-leaves-history tbody').innerText.includes('مقبول'), null, { timeout: 10000 }).catch(() => {});
ok('المدرس يرى القبول لحظياً', (await T.textContent('#table-leaves-history tbody')).includes('مقبول'));

/* ---------- رصيد الإجازات ---------- */
await T.click('[data-view="home"]');
await T.click('#my-info-btn');
await T.waitForFunction(() => document.getElementById('tp-balance').textContent.trim() === '14', null, { timeout: 10000 }).catch(() => {});
ok('رصيد المدرس = 15 - 1 عارضة', (await T.textContent('#tp-balance')).trim() === '14', await T.textContent('#tp-balance'));
await T.keyboard.press('Escape');

/* ---------- مظهر الرئيسية من الإعدادات ---------- */
ok('الخلفية الافتراضية: تهنئة العام الجديد مع الزينة', (await T.getAttribute('#home-hero', 'data-bg')) === 'newyear' && await T.evaluate(() => document.getElementById('home-hero').classList.contains('festive')));
await A.click('[data-view="admin"]');
await A.click('[data-action="admin-tab"][data-tab="appearance"]');
await A.click('.ap-opt[data-bg="purple"]');
ok('المدير يغيّر الخلفية فتتغير عند المدرس لحظياً', await T.waitForFunction(() => document.getElementById('home-hero').dataset.bg === 'purple', null, { timeout: 10000 }).then(() => true, () => false));
await A.uncheck('#ap-festive');
ok('إخفاء الزينة يصل للمدرس', await T.waitForFunction(() => !document.getElementById('home-hero').classList.contains('festive'), null, { timeout: 10000 }).then(() => true, () => false));
await A.setInputFiles('#ap-file', path.join(ROOT, 'img/greeting-2027.jpg'));
ok('رفع صورة خلفية من الجهاز تظهر للمدرس', await T.waitForFunction(() => document.getElementById('home-hero').dataset.bg === 'custom' && /^url\("data:image\/jpeg/.test(document.getElementById('hx-bg').style.backgroundImage), null, { timeout: 15000 }).then(() => true, () => false));
ok('الصورة المرفوعة تظهر في الإعدادات', await A.evaluate(() => document.getElementById('ap-custom-thumb').classList.contains('has') && document.querySelector('.ap-opt[data-bg="custom"]').classList.contains('active')));
await A.click('.ap-opt[data-bg="newyear"]');
await A.check('#ap-festive');
await T.waitForFunction(() => document.getElementById('home-hero').dataset.bg === 'newyear', null, { timeout: 10000 }).catch(() => {});

/* ---------- اختيارات الأداء اليومي (من تقارير الجمعية) ---------- */
await A.click('[data-view="admin"]');
await A.click('[data-action="admin-tab"][data-tab="activities"]');
await A.waitForSelector('#ch-banner [data-action="ch-import"]', { timeout: 10000 }).catch(() => {});
ok('اقتراح استيراد الاختيارات الجاهزة من التقارير', /جاهز للإضافة/.test(await A.textContent('#ch-banner')), await A.textContent('#ch-banner'));
await A.click('#ch-banner [data-action="ch-import"]');
await A.click('#office-form button[type=submit]');
await A.waitForFunction(() => /تم استيراد/.test(document.getElementById('toast').textContent), null, { timeout: 20000 }).catch(() => {});
ok('استيراد الاختيارات إلى الإعدادات', /تم استيراد \d+ اختيار/.test(await toastText(A)) && (await A.textContent('#ch-banner')).trim() === '', await toastText(A));
ok('أنواع الاختيارات الخمسة', (await A.$$eval('.ch-kind > b', els => els.filter(b => Number(b.textContent) > 0).length)) === 5);
await T.click('[data-view="home"]');
await T.click('[data-action="open-performance"]');
await T.selectOption('#perf-program', 'بروك');
const hasLesson = await T.waitForFunction(() => [...document.querySelectorAll('#pf-acts .pf-chip')].some(c => c.textContent.includes('مرض التيتانوس')), null, { timeout: 15000 }).then(() => true, () => false);
ok('المدرس يرى دروس بروك بوحداتها لحظياً', hasLesson && (await T.$$eval('#pf-acts .pf-group', els => els.length)) >= 4);
await T.evaluate(() => [...document.querySelectorAll('#pf-acts .pf-chip')].find(c => c.textContent.includes('مرض التيتانوس')).click());
await T.click('#pf-session [data-val="مسائي"]');
await T.fill('#pf-kids', '25');
await T.evaluate(() => [...document.querySelectorAll('#pf-method .pf-chip')].find(c => c.textContent.trim() === 'عرض صور').click());
await T.click('#pf-issue-wrap > summary');
await T.evaluate(() => [...document.querySelectorAll('#pf-issue .pf-chip')].find(c => c.textContent.trim() === 'عدم وجود شاشة عرض').click());
ok('عدّاد المختار في زر التسجيل', /نشاط واحد/.test(await T.textContent('#pf-submit-count')), await T.textContent('#pf-submit-count'));
await T.click('[data-action="submit-performance"]');
await T.waitForFunction(() => /تم تسجيل الأداء/.test(document.getElementById('toast').textContent), null, { timeout: 10000 }).catch(() => {});
ok('المدرس يسجل الأداء بالاختيارات', /تم تسجيل الأداء: نشاط واحد في بروك/.test(await toastText(T)), await toastText(T));

/* ---------- التقرير الشامل ---------- */
await A.click('[data-view="reports"]');
await A.click('#tab-btn-general');
await A.click('[data-action="generate-report"][data-kind="general"]');
await A.waitForSelector('#smart-report-container:not(.hidden)', { timeout: 15000 }).catch(() => {});
const reportText = await A.textContent('#smart-report-content');
ok('التقرير الشامل', ['الملخص التنفيذي', 'أبرز النتائج', 'اتجاهات الحضور', 'التوصيات المقترحة'].every(t => reportText.includes(t)), reportText.slice(0, 80));
ok('رسم اتجاه الحضور', await A.$eval('#sec-trends canvas', c => c.width > 0 && c.height > 0).catch(() => false));
ok('الأداء اليومي في التقرير: الأساليب والمعوقات وعدد الأولاد بدون عدد الجلسات', ['عدد الأولاد:', 'الأساليب والوسائل: عرض صور', 'عدم وجود شاشة عرض'].every(t => reportText.includes(t)) && !/جلس/.test(reportText), reportText.slice(reportText.indexOf('بروك'), reportText.indexOf('بروك') + 300));
await A.$eval('[data-rb-sec="team"]', el => el.click());
ok('إخفاء قسم من التقرير', await A.$eval('#sec-team', el => getComputedStyle(el).display === 'none'));
await A.$eval('[data-rb-sec="team"]', el => el.click());
ok('إظهار القسم مرة أخرى', await A.$eval('#sec-team', el => getComputedStyle(el).display !== 'none'));
const fileHead = async (d) => fs.readFileSync(await d.path()).slice(0, 2).toString();
const [repWord] = await Promise.all([A.waitForEvent('download'), A.click('[data-action="report-word"]:not([data-preview]):not([data-send])')]);
const [repXl] = await Promise.all([A.waitForEvent('download'), A.click('[data-action="report-excel"]:not([data-preview]):not([data-send])')]);
ok('تصدير التقرير Word و Excel', (await fileHead(repWord)) === 'PK' && (await fileHead(repXl)) === 'PK');
await A.screenshot({ path: OUT + 'e2e-report.png' });

/* ---------- معاينة Excel في التقارير ---------- */
{
  const pv = async (sel) => { await A.click(sel); await A.waitForSelector('.xp-page td', { timeout: 15000 }); const t = await A.innerText('.xp-page'); await A.click('.xp [data-xp="close"]'); return t; };
  ok('معاينة بيانات التقرير الشامل', /سجل حضور الطلاب/.test(await pv('[data-action="report-excel"][data-preview]')));
  ok('معاينة ملف بيانات التقرير', /طريقة الاستخدام/.test(await pv('[data-action="rd-export"][data-preview]')));
  ok('معاينة من لوحة الإعداد', /سجل حضور الطلاب/.test(await pv('[data-action="report-build-excel"][data-kind="general"][data-preview]')));
  for (const [tab, act, word] of [['students', 'export-students', 'حضور الطلاب'], ['absence', 'export-absence', 'متابعة الغياب'], ['teachers', 'export-teachers', 'كشف المدرسين']]) {
    await A.click(`#tab-btn-${tab}`); ok(`معاينة ${word}`, (await pv(`[data-action="${act}"][data-preview]`)).includes(word));
    const [d] = await Promise.all([A.waitForEvent('download'), A.click(`[data-action="${act}"]:not([data-preview]):not([data-send])`)]); ok(`تصدير ${word} ملف Excel حقيقي`, fs.readFileSync(await d.path()).slice(0, 2).toString() === 'PK');
  }
  await A.click('[data-action="export-teachers"][data-send]'); ok('زر إرسال مع كشف المدرسين', await A.waitForSelector('.sf-opt:not([disabled])', { timeout: 8000 }).then(() => true, () => false)); await A.keyboard.press('Escape'); ok('Esc يغلق بطاقة الإرسال', !(await A.locator('.sf').count()));
  await A.click('#tab-btn-general'); await A.click('[data-action="report-word"][data-send]'); await A.waitForSelector('.sf-opt:not([disabled])'); ok('إرسال التقرير الفني: Word أو Excel', /Word/.test(await A.innerText('.sf')) && /Excel/.test(await A.innerText('.sf'))); await A.click('.sf [data-sf="close"]');
}

/* ---------- بيانات التقرير في Excel ---------- */
{
  const { readXlsx } = await import('../js/finance/importer.js'), { zip } = await import('../js/ooxml.js');
  ok('المدرس لا يرى تصدير البيانات', !(await T.isVisible('#report-data-card')));
  const [dx] = await Promise.all([A.waitForEvent('download'), A.click('[data-action="rd-export"]:not([data-preview]):not([data-send])')]), sheets = await readXlsx(fs.readFileSync(await dx.path()));
  const get = (n) => sheets.find(s => s.name === n), att = get('الحضور'), n0 = att.rows.length - 1;
  ok('ملف البيانات فيه كل الأوراق', ['التعليمات', 'الطلاب', 'الحضور', 'الأداء اليومي', 'المنهج والاختيارات', 'إجازات الفريق'].every(get) && n0 > 0 && get('الطلاب').rows.length === 4);
  // تعديل الملف كما يفعل المستخدم: طالب جديد، وكشف حضور جديد، وسطر خطأ
  get('الطلاب').rows.push(['4', 'طالب من إكسيل', 'صباحي']);
  const src = att.rows[1], add = (codes) => { const r = [...src]; r[0] = ''; r[4] = codes; r[6] = ''; att.rows.push(r); }; add('4 1'); add('777');
  const col = (i) => String.fromCharCode(65 + i), esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const xs = (s) => `<worksheet><sheetData>${s.rows.map((r, i) => `<row r="${i + 1}">${Array.from(r, (v, j) => v === undefined || v === '' ? '' : typeof v === 'number' ? `<c r="${col(j)}${i + 1}"><v>${v}</v></c>` : `<c r="${col(j)}${i + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const file = OUT + 'data.xlsx'; fs.writeFileSync(file, zip([['xl/workbook.xml', `<workbook><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" r:id="r${i}"/>`).join('')}</sheets></workbook>`], ['xl/_rels/workbook.xml.rels', `<Relationships>${sheets.map((_, i) => `<Relationship Id="r${i}" Target="worksheets/s${i}.xml"/>`).join('')}</Relationships>`], ...sheets.map((s, i) => [`xl/worksheets/s${i}.xml`, xs(s)])]));
  await A.setInputFiles('#rd-file', file); await A.waitForSelector('[data-action="rd-save"]');
  const pv = await A.textContent('#office-modal-body');
  ok('المعاينة: تغييران، والكود الخطأ مذكور ولن يُحفظ', /حفظ 2 تغيير/.test(pv) && /777/.test(pv) && /أثر التغييرات/.test(pv), pv.slice(0, 900));
  await wait(400); await A.locator('#office-modal').screenshot({ path: OUT + 'e2e-rd-preview.png' });
  const [bk] = await Promise.all([A.waitForEvent('download'), A.click('[data-action="rd-save"]')]);
  ok('نسخة احتياطية قبل الحفظ', JSON.parse(fs.readFileSync(await bk.path(), 'utf8')).collections.attendance.length === n0);
  await A.waitForSelector('#office-modal', { state: 'hidden', timeout: 15000 });
  ok('تم الحفظ', /تم حفظ 2/.test(await toastText(A)), await toastText(A));
  await A.setInputFiles('#rd-file', file); await A.waitForFunction(() => /لا توجد تغييرات صالحة/.test(document.getElementById('office-modal-body').textContent), null, { timeout: 15000 }).then(() => ok('استيراد نفس الملف مرة أخرى لا يكرر', true), () => ok('استيراد نفس الملف مرة أخرى لا يكرر', false));
  await A.click('#office-modal [data-action="close-modal"]');
  await A.click('[data-action="generate-report"][data-kind="general"]'); await A.waitForFunction(() => /طالب من إكسيل/.test(document.getElementById('sec-students').textContent), null, { timeout: 10000 }).catch(() => {});
  ok('البيانات الجديدة تدخل التقرير', /طالب من إكسيل/.test(await A.textContent('#sec-students')));
}

/* ---------- النسخة المعدّلة من التقرير ---------- */
const original = await A.textContent('#sec-summary');
ok('زر «تعديل النسب» مخفي', !(await A.isVisible('#rpt-adjust-btn')));
// الأداة نفسها تبقى مختبرة حتى إعادة إظهارها
await A.$eval('#rpt-adjust-btn', b => { b.classList.remove('hidden'); b.click(); });
await A.fill('#of-f-attend', '35');
ok('نسبة مستحيلة بأعداد التقرير تُرفض بسبب واضح', /غير ممكنة/.test(await A.textContent('#adj-preview')), await A.textContent('#adj-preview'));
await A.fill('#of-f-attend', '100'); await A.fill('#of-f-reach', '67');
await wait(400); await A.locator('#office-modal').screenshot({ path: OUT + 'e2e-adjust-form.png' });
ok('معاينة الأرقام قبل وبعد', (await A.locator('#adj-preview tbody tr').count()) > 0, await A.textContent('#adj-preview'));
await A.click('#office-form button[type=submit]');
await A.waitForSelector('#office-modal', { state: 'hidden', timeout: 10000 }).catch(() => {});
const notice = await A.textContent('.rd-modified').catch(() => '');
ok('تنبيه النسخة المعدّلة أول التقرير بالنسبة الفعلية والجديدة', /نسخة معدّلة/.test(notice) && /لا تطابق سجلات/.test(notice) && /نسبة الوصول: الفعلي 100%/.test(notice), notice);
ok('الأرقام تغيرت في النسخة', (await A.textContent('#sec-summary')) !== original);
await wait(400); await A.locator('#smart-report-container').screenshot({ path: OUT + 'e2e-adjusted.png' });
await A.emulateMedia({ media: 'print' }); await A.evaluate(() => document.body.classList.add('printing-report'));
ok('التنبيه يظهر في الطباعة', await A.isVisible('.rd-modified'));
await A.evaluate(() => document.body.classList.remove('printing-report')); await A.emulateMedia({ media: null });
for (const t of ['word', 'excel']) { const [d] = await Promise.all([A.waitForEvent('download'), A.click(`[data-action="report-${t}"]:not([data-preview]):not([data-send])`)]); ok(`التنبيه داخل ملف ${t}`, fs.readFileSync(await d.path()).toString('utf8').includes('لا تطابق سجلات الحضور')); }
await A.click('[data-action="toggle-edit"]');
ok('التنبيه خارج الأجزاء القابلة للتحرير', await A.$eval('.rd-modified', el => !el.isContentEditable));
await A.click('[data-action="toggle-edit"]');
await A.click('[data-action="generate-report"][id="rpt-regen-btn"]'); await A.waitForSelector('#sec-summary');
ok('التقرير الأصلي والسجلات كما هي', (await A.textContent('#sec-summary')) === original && !(await A.locator('.rd-modified').count()));

/* ---------- الشؤون الإدارية والمالية ---------- */
const money = (n) => new Intl.NumberFormat('ar-EG-u-nu-latn', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const submitForm = async (p) => { await p.click('#office-form button[type=submit]'); await wait(1200); };
const openTile = async (p, id) => { await p.click('.nav-item[data-view="office"]'); if (await p.isVisible('[data-action="of-home"]')) await p.click('[data-action="of-home"]'); await p.click(`[data-action="of-open"][data-panel="${id}"]`); await wait(300); };

ok('المدرس لا يرى أقسام المالية', (await (async () => { await T.click('.nav-item[data-view="office"]'); await wait(300); return (await T.locator('[data-panel="treasury"]').count()) === 0 && (await T.locator('[data-panel="my-requests"]').count()) === 1; })()));

// المدير: ملفات الموظفين من حسابات المستخدمين
await openTile(A, 'employees');
await A.click('[data-action="of-import-users"]');
await wait(1500);
ok('إنشاء ملفات الموظفين من المستخدمين', (await A.locator('[data-action="of-edit-employee"]').count()) === 2);
await A.locator('tr', { hasText: 'محمد' }).locator('[data-action="of-edit-employee"]').click();
await A.fill('#of-f-baseSalary', '3000'); await A.fill('#of-f-insurance', '100'); await A.fill('#of-f-jobTitle', 'مدرس كمبيوتر');
await submitForm(A);
ok('تعديل راتب الموظف', (await A.textContent('#office-panel-body')).includes(money(3000)));

// المدرس: طلب سلفة ومطالبة مالية
await openTile(T, 'my-requests');
await T.click('[data-action="of-new-request"]');
await T.selectOption('#of-f-type', 'سلفة');
await T.fill('#of-f-amount', '600'); await T.fill('#of-f-installments', '2'); await T.fill('#of-f-title', 'ظروف طارئة');
await submitForm(T);
ok('المدرس يرسل طلب سلفة', (await T.textContent('#office-panel-body')).includes('قيد المراجعة'));
await openTile(T, 'my-claims');
await T.click('[data-action="of-new-claim"]');
await T.selectOption('#of-f-category', 'مواصلات');
await T.fill('#of-f-amount', '150'); await T.fill('#of-f-description', 'مواصلات رحلة الأطفال');
{ const { PDFDocument } = await import('../js/vendor/pdf-lib.js'), d = await PDFDocument.create(); d.addPage(); await T.click('[data-doc="files"]'); await T.setInputFiles('[data-ds-file]:not([data-ds-cam])', { name: 'فاتورة.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await d.save()) }); await T.waitForSelector('.ds-row'); await T.click('[data-ds="save"]'); await T.waitForSelector('.ds', { state: 'detached' }); }
await submitForm(T);
await T.click('[data-action="fin-attach"][data-col="claims"]'); ok('المدرس يرى مستند مطالبته', await T.waitForSelector('[data-action="fin-open-doc"]', { timeout: 8000 }).then(() => true, () => false)); await T.click('#office-modal [data-action="close-modal"]');
ok('المدرس يرسل مطالبة مالية', (await T.textContent('#office-panel-body')).includes(money(150)));

// المدير: اعتماد السلفة (تبدأ هذا الشهر) والمطالبة وصرفها
await openTile(A, 'requests');
await A.waitForSelector('[data-action="of-approve-request"]', { timeout: 10000 }).catch(() => {});
ok('المدير يستلم الطلب لحظياً', (await A.locator('[data-action="of-approve-request"]').count()) === 1);
await A.click('[data-action="of-approve-request"]');
const thisMonth = await A.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
await A.fill('#of-f-startMonth', thisMonth);
await submitForm(A);
await openTile(A, 'advances');
ok('اعتماد السلفة ينشئ سلفة بأقساط', (await A.textContent('#office-panel-body')).includes(`2 × ${money(300)}`), await A.textContent('#office-panel-body'));
await openTile(A, 'claims');
await A.click('[data-action="of-approve-claim"]'); await submitForm(A);
await A.click('[data-action="of-pay-claim"]'); await submitForm(A);
ok('صرف المطالبة', (await A.textContent('#office-panel-body')).includes('تم الصرف'));
{ const [d] = await Promise.all([A.waitForEvent('download'), A.click('[data-action="fin-xl"][data-model="claims"]')]); const x = fs.readFileSync(await d.path()).toString('utf8'); ok('شيت Excel للمطالبات', x.startsWith('PK') && x.includes('صاحب المطالبة') && x.includes('مواصلات رحلة الأطفال')); }

// مكافأة وخصم على الشهر
await openTile(A, 'adjustments');
await A.click('[data-action="of-new-adjustment"]');
await A.selectOption('#of-f-employeeId', { label: 'محمد' });
await A.selectOption('#of-f-kind', 'bonus');
await A.fill('#of-f-amount', '200');
await submitForm(A);

// الخزينة: إيراد
await openTile(A, 'treasury');
await A.click('[data-action="of-new-tx"][data-type="income"]');
await A.fill('#of-f-amount', '10000'); await A.fill('#of-f-party', 'متبرع');
await submitForm(A);
ok('رصيد الخزينة = 10000 - سلفة 600 - مطالبة 150', (await A.textContent('#office-panel-body')).includes(money(9250)), (await A.textContent('#office-panel-body')).slice(0, 300));

// كشف المرتبات: 3000 + 200 مكافأة - 300 قسط - 100 تأمينات = 2800
await openTile(A, 'payroll');
await wait(600);
ok('معاينة كشف المرتبات محسوبة', (await A.textContent('#office-panel-body')).includes(money(2800)), (await A.textContent('#office-panel-body')).slice(0, 400));
await A.click('[data-action="of-approve-payroll"]');
await wait(1500);
ok('اعتماد الكشف', (await A.textContent('#office-panel-body')).includes('معتمد'));
await A.click('[data-action="of-pay-payroll"]'); await submitForm(A);
await openTile(A, 'treasury');
ok('صرف المرتبات يسجل في الخزينة', (await A.textContent('#office-panel-body')).includes(money(9250 - 2800)));
await A.screenshot({ path: OUT + 'e2e-treasury.png' });

// المدرس يرى قسيمته لحظياً والسلفة المتبقية
await openTile(T, 'my-salary');
await T.waitForFunction((v) => document.getElementById('office-panel-body').innerText.includes(v), money(2800), { timeout: 10000 }).catch(() => {});
const salaryText = await T.textContent('#office-panel-body');
ok('المدرس يرى قسيمة مرتبه', salaryText.includes(money(2800)) && salaryText.includes(money(300)), salaryText.slice(0, 400));
await T.screenshot({ path: OUT + 'e2e-my-salary.png' });
await openTile(T, 'my-requests');
ok('المدرس يرى اعتماد طلبه', (await T.textContent('#office-panel-body')).includes('معتمد'));

await A.click('.nav-item[data-view="office"]'); await A.click('[data-action="of-home"]').catch(() => {});
await A.screenshot({ path: OUT + 'e2e-office-home.png' });
await openTile(A, 'reports'); await wait(500);
ok('التقرير المالي السنوي', (await A.textContent('#office-panel-body')).includes(money(10000)));

/* ---------- النماذج والمستندات ---------- */
await A.click('[data-action="of-home"]').catch(() => {});
await openTile(A, 'documents'); await wait(300);
await A.click('[data-action="dc-new"][data-type="budget"]');
await A.fill('[data-bind="meta.project"]', 'مشروع الاختبار');
await A.fill('[data-bind="cell.main.0.0.item"]', 'وجبات');
await A.fill('[data-bind="cell.main.0.0.count"]', '4');
await A.fill('[data-bind="cell.main.0.0.price"]', '250');
ok('الميزانية تحسب المبلغ والمصاريف الإدارية لحظياً', (await A.textContent('[data-grand="main|amount"]')) === '1,000.00' && (await A.textContent('[data-sum="main|1"]')) === '1,100.00');
ok('الحفظ التلقائي للمستند', await A.waitForFunction(() => { const t = document.getElementById('dc-status').textContent; return t.includes('محفوظ') && !t.includes('غير'); }, null, { timeout: 10000 }).then(() => true, () => false));
await A.fill('[data-bind="cell.main.0.0.count"]', '9');
ok('التعديل يعيد الحساب', (await A.textContent('[data-grand="main|amount"]')) === '2,250.00');
await A.keyboard.press('Control+z'); await wait(200);
ok('التراجع (Ctrl+Z) يعيد القيمة السابقة', (await A.inputValue('[data-bind="cell.main.0.0.count"]')) === '4' && (await A.textContent('[data-grand="main|amount"]')) === '1,000.00');
await A.click('[data-action="dc-view"][data-view="preview"]'); await wait(300);
ok('المعاينة تعرض المستند بترويسة الجمعية', (await A.textContent('.dc-sheet')).includes('ميزانية تقديرية لمشروع الاختبار') && (await A.isVisible('.dc-sheet .dp-head')));
await A.click('[data-action="dc-view"][data-view="edit"]'); await wait(200);
await A.waitForFunction(() => { const t = document.getElementById('dc-status').textContent; return t.includes('محفوظ') && !t.includes('غير'); }, null, { timeout: 10000 }).catch(() => {});
const [wordDl] = await Promise.all([A.waitForEvent('download'), A.click('[data-action="dc-word"]:not([data-preview]):not([data-send])')]);
await A.click('[data-action="dc-excel"][data-preview]:visible'); await A.waitForSelector('.xp-page td'); ok('معاينة Excel لمستند من النماذج', (await A.locator('.xp-page td').count()) > 10); await A.click('.xp [data-xp="close"]');
const [xlDl] = await Promise.all([A.waitForEvent('download'), A.click('[data-action="dc-excel"]:not([data-preview]):not([data-send])')]);
const head = async (d) => (await import('fs')).readFileSync(await d.path()).slice(0, 2).toString();
ok('تصدير Word و Excel', (await head(wordDl)) === 'PK' && (await head(xlDl)) === 'PK');
await A.click('[data-action="dc-back"]'); await wait(500);
ok('المستند محفوظ في القائمة', (await A.textContent('#office-panel-body')).includes('ميزانية تقديرية لمشروع الاختبار'));
await A.reload();
await A.waitForSelector('#app-content', { state: 'visible', timeout: 15000 });
await A.click('.nav-item[data-view="office"]'); await openTile(A, 'documents'); await wait(800);
ok('المستند باقٍ بعد إعادة التحميل', (await A.textContent('#office-panel-body')).includes('ميزانية تقديرية لمشروع الاختبار'));

/* ---------- تخصيص المستند وحفظه كنموذج ---------- */
const saved = async () => A.waitForFunction(() => { const t = document.getElementById('dc-status').textContent; return t.includes('محفوظ') && !t.includes('غير'); }, null, { timeout: 10000 }).then(() => true, () => false);
await A.click('.dc-card-title[data-action="dc-open"]'); await wait(300);
await A.click('[data-action="dc-cols"][data-key="main"]'); await wait(200);
ok('لوحة تخصيص الأعمدة', await A.isVisible('.dc-colpanel'));
await A.uncheck('[data-dc-colshow="main|count"]'); await wait(250);
ok('إخفاء عمود من الجدول', (await A.$$('.dc-tblblock [data-colhead="main|count"]')).length === 0 && (await A.$$('.dc-tblblock [data-colhead="main|price"]')).length > 0 && (await A.textContent('[data-grand="main|amount"]')) === '1,000.00');
await A.fill('.dc-colpanel [data-bind="colname.main.item"]', 'الصنف'); await wait(150);
ok('تغيير اسم العمود يظهر لحظياً', (await A.textContent('.dc-tblblock [data-colhead="main|item"]')) === 'الصنف');
await A.click('.dc-colpanel [data-action="dc-col-add"]'); await wait(250);
await A.fill('[data-bind="colname.main.x1"]', 'ملاحظة');
await A.fill('[data-bind="cell.main.0.0.x1"]', 'تُصرف شهرياً');
ok('إضافة عمود جديد لجدول النموذج', (await A.inputValue('[data-bind="cell.main.0.0.x1"]')) === 'تُصرف شهرياً');
await A.click('[data-action="dc-xb-add"][data-kind="list"]'); await wait(250);
await A.keyboard.type('بند مضاف للتجربة');
await A.keyboard.press('Enter'); await wait(250);
await A.keyboard.type('بند ثانٍ');
ok('إضافة قائمة بنود، و Enter يضيف بنداً', (await A.$$('.dc-xb .dc-li')).length === 2);
if (!(await A.$eval('details[data-box="style"]', (el) => el.open))) await A.click('details[data-box="style"] > summary');
await A.click('[data-action="dc-style"][data-k="theme"][data-v="green"]'); await wait(250);
ok('تغيير ألوان المستند', ((await A.getAttribute('.dc-paper', 'style')) || '').includes('--dp-primary:#1F5E3B'));
await A.click('[data-action="dc-view"][data-view="preview"]'); await wait(400);
const sheetHeads = await A.$$eval('.dc-sheet th', (ths) => ths.map(th => th.textContent.trim()));
ok('المعاينة بالأعمدة المخصصة والقسم المضاف', sheetHeads.includes('الصنف') && sheetHeads.includes('ملاحظة') && !sheetHeads.includes('العدد') && (await A.textContent('.dc-sheet')).includes('بند مضاف للتجربة'), JSON.stringify(sheetHeads));
await A.click('[data-action="dc-view"][data-view="edit"]'); await wait(200);
ok('حفظ التخصيص تلقائياً', await saved());
await A.click('.dc-bar .dc-more > summary'); await A.click('.dc-bar [data-action="dc-save-tpl"]'); await wait(300);
await A.fill('#of-f-name', 'موازنة برنامج نموذجية');
await A.click('#office-form button[type="submit"]'); await wait(1200);
await A.click('[data-action="dc-back"]'); await wait(500);
ok('النموذج يظهر في «نماذجي»', (await A.textContent('.dc-mytpls').catch(() => '')).includes('موازنة برنامج نموذجية'));
await A.click('[data-action="dc-from-tpl"]'); await wait(400);
const fromHeads = await A.$$eval('.dc-tblblock [data-colhead^="main|"]', (els) => [...new Set(els.map(e => e.textContent.trim()))]);
ok('مستند جديد من النموذج: نفس الأعمدة والأقسام وجدول فارغ', fromHeads.includes('الصنف') && fromHeads.includes('ملاحظة') && !fromHeads.includes('العدد') && (await A.inputValue('[data-bind="cell.main.0.0.item"]')) === '' && (await A.$$('.dc-xb .dc-li')).length === 2, JSON.stringify(fromHeads));
await A.fill('[data-bind="meta.project"]', 'مشروع من النموذج');
ok('حفظ المستند المنشأ من النموذج', await saved());
await A.click('[data-action="dc-back"]'); await wait(500);
const libText = await A.textContent('#office-panel-body');
ok('المستند الجديد مرتبط بالنموذج', libText.includes('ميزانية تقديرية لمشروع من النموذج') && (await A.textContent('.dc-cards')).includes('موازنة برنامج نموذجية'));
await A.screenshot({ path: OUT + 'e2e-documents-mytpl.png' });

/* ---------- شهادات التقدير ---------- */
await A.click('[data-action="dc-new"][data-type="certificate"]'); await wait(300);
await A.fill('[data-bind="cell.main.0.0.name"]', 'طالب متفوق');
await A.fill('[data-bind="cell.main.0.1.name"]', 'طالبة متفوقة');
ok('معاينة الشهادة وعددها', (await A.textContent('[data-certprev]')).includes('طالب متفوق') && (await A.textContent('[data-certcount]')).includes('2'));
const [certDl] = await Promise.all([A.waitForEvent('download'), A.click('[data-action="dc-word"]:not([data-preview]):not([data-send])')]);
ok('تصدير الشهادات إلى Word', (await head(certDl)) === 'PK');
await A.click('[data-action="dc-back"]'); await wait(300);

/* ---------- تقرير برنامج من الأداء اليومي (نمط تقرير بروك) ---------- */
await A.click('[data-action="dc-new"][data-type="program-report"]'); await wait(300);
await A.evaluate(() => document.querySelector('[data-action="dc-fill-performance"]').click()); await wait(300);
await A.selectOption('#of-f-program', 'بروك');
await A.click('#office-form button[type=submit]');
await A.waitForFunction(() => [...document.querySelectorAll('[data-bind$=".lesson"]')].some(i => i.value.includes('التيتانوس')), null, { timeout: 10000 }).catch(() => {});
const lessonRow = await A.evaluate(() => {
  const i = [...document.querySelectorAll('[data-bind$=".lesson"]')].find(x => x.value.includes('التيتانوس'));
  if (!i) return null;
  const pre = i.dataset.bind.replace(/\.lesson$/, '');
  const v = (k) => (document.querySelector(`[data-bind="${pre}.${k}"]`) || {}).value || '';
  return { pm: v('pm'), count: v('count'), activity: v('activity'), unit: (document.querySelector(`[data-bind="sec.${pre.split('.')[1]}.${pre.split('.')[2]}"]`) || {}).value };
});
ok('تقرير البرنامج يُملأ من الأداء: الدرس بوحدته وتاريخه المسائي وعدد الأولاد والأساليب', !!lessonRow && lessonRow.count === '25' && !!lessonRow.pm && lessonRow.activity === 'عرض صور' && /الوحدة الثالثة/.test(lessonRow.unit), JSON.stringify(lessonRow));
ok('ملاحظات التقرير من المعوقات', ((await A.inputValue('[data-bind="texts.notes"]').catch(() => '')) || '').includes('عدم وجود شاشة عرض'));
await A.click('[data-action="dc-back"]'); await wait(300);
await openTile(T, 'my-requests').catch(() => {});
ok('الموظف لا يرى قسم النماذج', !(await T.isVisible('[data-panel="documents"]')));

/* ---------- تثبيت نسخة للمدرسين وإنهاء التعديل ---------- */
const waitToast = (p, re, ms = 12000) => p.waitForFunction((src) => new RegExp(src).test(document.getElementById('toast').textContent), re.source, { timeout: ms }).then(() => true, () => false);
const typeAtEnd = async (p, sel, text) => {
  await p.$eval(sel, (el) => {
    el.focus();
    const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await p.keyboard.type(text);
};
await A.click('[data-action="of-home"]').catch(() => {});
await A.click('[data-view="reports"]');
await A.click('#tab-btn-general');
await A.click('[data-action="generate-report"][data-kind="general"]');
await A.waitForSelector('#smart-report-container:not(.hidden)', { timeout: 15000 });
ok('زر «تثبيت للمدرسين» للمدير', await A.isVisible('#rpt-share-btn') && (await A.textContent('#rpt-share-btn')).includes('تثبيت للمدرسين'));
const hadFinance = await A.$('#sec-finance').then(Boolean);
await A.click('#rpt-share-btn');
ok('نافذة اختيار المدرسين عند التثبيت («كل المدرسين» مبدئياً)', await A.waitForSelector('#audience-modal', { state: 'visible', timeout: 5000 }).then(() => true, () => false)
  && await A.isChecked('input[name="aud-mode"][value="all"]'));
await A.click('#aud-confirm');
ok('تثبيت التقرير', await waitToast(A, /ثُبّتت النسخة/), await toastText(A));
ok('الزر يتحول إلى «إنهاء التعديل»', (await A.textContent('#rpt-share-btn')).includes('إنهاء التعديل'));
await T.click('.nav-item[data-view="home"]');
ok('التقرير يظهر على الشاشة الرئيسية للمدرس', await T.waitForSelector('#shared-home .sh-item', { timeout: 10000 }).then(() => true, () => false));
await T.click('#shared-home .sh-item');
await T.waitForSelector('#smart-report-container:not(.hidden) #smart-report-content', { timeout: 10000 });
ok('المدرس يفتح التقرير قابلاً للتعديل', (await T.getAttribute('#smart-report-content', 'contenteditable')) === 'true' && await T.isVisible('#rpt-save-btn') && !(await T.isVisible('#rpt-share-btn')));
ok('القسم المالي لا يُشارك مع المدرسين', !(await T.$('#sec-finance')), String(hadFinance));
await typeAtEnd(T, '#sec-summary p', ' ملاحظة المدرس');
await T.click('#rpt-save-btn');
ok('المدرس يحفظ تعديله', await waitToast(T, /تم حفظ تعديلاتك|تم الحفظ/), await toastText(T));
ok('تعديل المدرس يصل للمدير لحظياً', await A.waitForFunction(() => document.getElementById('smart-report-content').textContent.includes('ملاحظة المدرس'), null, { timeout: 10000 }).then(() => true, () => false));
// المدير يعدل قسماً آخر في الوقت نفسه: يُدمج ولا يمحو تعديل المدرس
await typeAtEnd(A, '#sec-recs :is(li, p)', ' توصية المدير');
ok('تعديل المدير يُدمج ويصل للمدرس', await T.waitForFunction(() => document.getElementById('smart-report-content').textContent.includes('توصية المدير'), null, { timeout: 15000 }).then(() => true, () => false));
ok('تعديل المدرس باقٍ بعد الدمج', (await T.textContent('#smart-report-content')).includes('ملاحظة المدرس'));
await A.click('#rpt-share-btn');
ok('إنهاء التعديل يحفظ النسخة النهائية', await waitToast(A, /انتهى التعديل/), await toastText(A));
ok('النسخة النهائية فيها التعديلات والقسم المالي', (await A.textContent('#smart-report-content')).includes('ملاحظة المدرس') && (!hadFinance || !!(await A.$('#sec-finance'))));
ok('المدرس يُبلَّغ بانتهاء التعديل وتختفي البطاقة', await waitToast(T, /أنهى المدير التعديل/) && await T.waitForSelector('#shared-home', { state: 'hidden', timeout: 10000 }).then(() => true, () => false));
await openTile(A, 'documents'); await wait(500);
ok('التقرير محفوظ في الملفات المحفوظة', (await A.textContent('#office-panel-body')).includes('التقارير الشاملة المحفوظة'));
await A.click('.dc-card [data-action="dc-open"][data-id] >> nth=-1').catch(() => {});
const repCard = await A.$$eval('.dc-card', cs => cs.filter(c => c.textContent.includes('التقرير الشامل') && c.querySelector('.dc-card-type .fa-file-contract')).length);
ok('بطاقة التقرير المحفوظ', repCard >= 1);

// مستند من النماذج
await openTile(A, 'documents'); await wait(300);
await A.click('[data-action="dc-new"][data-type="budget"]');
await A.fill('[data-bind="meta.project"]', 'مشروع مشترك');
await A.click('[data-action="dc-share"]');
await A.waitForSelector('#audience-modal', { state: 'visible', timeout: 5000 });
await A.click('#aud-confirm');
ok('تثبيت مستند للمدرسين', await waitToast(A, /ثُبّت المستند/), await toastText(A));
await T.click('.nav-item[data-view="home"]');
await T.waitForSelector('#shared-home .sh-item', { timeout: 10000 }).catch(() => {});
await T.click('#shared-home .sh-item');
ok('المدرس يفتح المستند في المحرر', await T.waitForSelector('[data-bind="cell.main.0.0.item"]', { timeout: 10000 }).then(() => true, () => false));
await T.fill('[data-bind="cell.main.0.0.item"]', 'أدوات المدرس');
ok('حفظ تلقائي لتعديل المدرس', await T.waitForFunction(() => /نسخة مشتركة — محفوظة/.test(document.getElementById('dc-status').textContent), null, { timeout: 10000 }).then(() => true, () => false), await T.textContent('#dc-status').catch(() => ''));
ok('تعديل المدرس يظهر عند المدير', await A.waitForFunction(() => (document.querySelector('[data-bind="cell.main.0.0.item"]') || {}).value === 'أدوات المدرس', null, { timeout: 10000 }).then(() => true, () => false));
await A.click('[data-action="dc-share"]');
ok('إنهاء التعديل على المستند', await waitToast(A, /انتهى التعديل/), await toastText(A));
await A.click('[data-action="dc-back"]'); await wait(500);
ok('المستند المحفوظ فيه تعديل المدرس واسمه', /عدّله:/.test(await A.textContent('#office-panel-body')));
ok('المدرس يخرج من المستند بعد الإنهاء', await waitToast(T, /أنهى المدير التعديل/));

/* ---------- تقرير البرنامج وتثبيته لمدرس بعينه ---------- */
await A.click('[data-action="of-home"]').catch(() => {});
await A.click('[data-view="admin"]');
await A.click('[data-action="admin-tab"][data-tab="users"]'); await wait(300);
await A.click('[data-action="new-user"]');
await A.fill('#ue-name', 'سارة'); await A.fill('#ue-username', 'sara'); await A.fill('#ue-password', 'teach2');
await A.click('[data-action="save-user"]');
await A.waitForFunction(() => document.querySelectorAll('#table-admin-users tbody tr').length === 3, null, { timeout: 15000 }).catch(() => {});
await A.click('[data-view="reports"]');
await A.click('#tab-btn-programs');
const progName = await A.$eval('#prb-program', s => s.value);
ok('تبويب «تقرير البرنامج»: قائمة البرامج والأكثر تنفيذاً مختار مبدئياً', !!progName && (await A.$$eval('#prb-program option', os => os.filter(o => o.value).length)) >= 3, progName);
ok('خيارات مطابقة للتقرير الشامل (الأقسام والمقارنة والصياغة)', (await A.locator('#prb-sections [data-prb-sec]').count()) === 8 && await A.isVisible('label.rb-switch:has(#prb-compare)') && await A.isVisible('label.rb-switch:has(#prb-narrative)'));
await A.click('#program-builder [data-action="generate-report"]');
await A.waitForSelector('#sub-view-programs #smart-report-container:not(.hidden)', { timeout: 15000 });
ok('تقرير البرنامج يُنشأ في تبويبه', (await A.textContent('#smart-report-container .rd-title h1')).includes(`تقرير برنامج ${progName}`));
ok('أقسام تقرير البرنامج', await A.evaluate(() => ['summary', 'trends', 'activities', 'students', 'followup', 'recs'].every(k => document.getElementById('sec-' + k) && !document.getElementById('sec-' + k).classList.contains('rd-off'))));
ok('«فريق العمل» غير مختار مبدئياً في تقرير البرنامج', await A.evaluate(() => document.getElementById('sec-team').classList.contains('rd-off')));
ok('ملخص البرنامج من سجلاته', /نُفّذ برنامج/.test(await A.textContent('#sec-summary .rd-lead')) && !/جلس/.test(await A.textContent('#smart-report-content')), await A.textContent('#sec-summary .rd-lead'));
await A.click('#prb-sections label:has([data-prb-sec="followup"])');
ok('إخفاء قسم من الإعداد يخفيه من الورقة', await A.evaluate(() => document.getElementById('sec-followup').classList.contains('rd-off')));
await A.click('#prb-sections label:has([data-prb-sec="followup"])');
// Chromium بدون واجهة يسمّي الملفات العربية «download»؛ نقرأ الاسم من الرابط نفسه
await A.evaluate(() => { const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.__dlName = this.download; return c.call(this); }; });
const [progWord] = await Promise.all([A.waitForEvent('download'), A.click('#report-controls [data-action="report-word"]:not([data-preview]):not([data-send])')]);
const progWordName = await A.evaluate(() => window.__dlName);
ok('تقرير البرنامج إلى Word', (await head(progWord)) === 'PK' && progWordName.startsWith(`تقرير برنامج ${progName}`), progWordName);
const [progXlsx] = await Promise.all([A.waitForEvent('download'), A.click('#report-controls [data-action="report-excel"]:not([data-preview]):not([data-send])')]);
ok('بيانات تقرير البرنامج إلى Excel', (await head(progXlsx)) === 'PK');
await A.click('#rpt-share-btn');
await A.waitForSelector('#audience-modal', { state: 'visible', timeout: 5000 });
ok('قائمة المدرسين في نافذة التثبيت', (await A.locator('#aud-list .rb-chip').count()) === 2);
await A.click('label.aud-opt:has(input[value="some"])');
await A.click('#aud-confirm');
ok('«مدرسون محددون» بدون اختيار: تنبيه ولا يُثبَّت', await waitToast(A, /اختر مدرساً واحداً/) && await A.isVisible('#audience-modal'));
await A.click('label.aud-opt:has(input[value="all"])');
await A.click('#aud-list label:has-text("سارة")');
ok('اختيار مدرس يحوّل إلى «مدرسون محددون»', await A.isChecked('input[name="aud-mode"][value="some"]'));
await A.click('#aud-confirm');
ok('تثبيت تقرير البرنامج لمدرس بعينه', await waitToast(A, /ثُبّتت النسخة/), await toastText(A));
ok('المدير يرى لمن ثُبّتت النسخة', (await A.textContent('#report-stamp')).includes('سارة') && await A.isVisible('#rpt-audience-btn'));
await T.click('.nav-item[data-view="home"]'); await wait(2000);
ok('المدرس غير المختار لا يرى النسخة', !(await T.isVisible('#shared-home .sh-item')));
await A.click('#rpt-audience-btn');
await A.click('#aud-list label:has-text("محمد")');
await A.click('#aud-confirm');
ok('بعد إضافته تظهر النسخة للمدرس لحظياً', await T.waitForSelector('#shared-home .sh-item', { timeout: 10000 }).then(() => true, () => false));
await T.click('#shared-home .sh-item');
ok('المدرس يفتح تقرير البرنامج قابلاً للتعديل بدون إعداد التقرير', await T.waitForSelector('#sub-view-programs #smart-report-content[contenteditable="true"]', { timeout: 10000 }).then(() => true, () => false) && !(await T.isVisible('#program-builder')));
await A.click('#rpt-audience-btn');
await A.click('#aud-list label:has-text("محمد")');
await A.click('#aud-confirm');
ok('إزالة المدرس تغلق النسخة عنده', await waitToast(T, /أنهى المدير التعديل/));
await A.click('#rpt-share-btn');
ok('إنهاء التعديل على تقرير البرنامج', await waitToast(A, /انتهى التعديل/), await toastText(A));
await openTile(A, 'documents'); await wait(500);
ok('تقرير البرنامج في الملفات المحفوظة بنوعه', await A.$$eval('.dc-card', cs => cs.some(c => c.querySelector('.dc-card-type .fa-layer-group') && c.textContent.includes('تقرير برنامج'))));

/* ---------- المدير يعيّن كلمة مرور جديدة ---------- */
await A.click('[data-action="of-home"]').catch(() => {});
await A.click('[data-view="admin"]');
await A.click('[data-action="admin-tab"][data-tab="users"]'); await wait(300);
await A.click('tr[data-action="edit-user"]:has-text("mohamed")');
ok('زر «تعيين كلمة مرور جديدة» في بيانات المستخدم', await A.isVisible('#ue-setpw-btn'));
await A.click('#ue-setpw-btn');
ok('كلمة مرور مقترحة', (await A.inputValue('#sp-password')).length >= 6);
await A.fill('#sp-password', 'newpass9');
await A.click('[data-action="set-password"]');
await A.waitForSelector('#set-password-modal', { state: 'hidden', timeout: 15000 }).catch(() => {});
ok('تعيين كلمة المرور', !(await A.isVisible('#set-password-modal')));
ok('المدرس المتصل بكلمة المرور القديمة يخرج تلقائياً', await T.waitForSelector('#login-form', { state: 'visible', timeout: 15000 }).then(() => true, () => false));
await T.fill('#user-input', 'mohamed'); await T.fill('#pass-input', 'teach1'); await T.press('#pass-input', 'Enter'); await wait(2500);
ok('كلمة المرور القديمة لا تعمل', !(await T.isVisible('#app-content')), await toastText(T));
await T.fill('#user-input', 'mohamed'); await T.fill('#pass-input', 'newpass9'); await T.press('#pass-input', 'Enter');
ok('الدخول بكلمة المرور الجديدة', await T.waitForSelector('#app-content', { state: 'visible', timeout: 15000 }).then(() => true, () => false));
ok('نفس المستخدم وصلاحياته', (await T.textContent('#display-name')).includes('محمد') && (await T.textContent('#display-role')).includes('مدرس'));
await openLeaves(T);
ok('سجلات المدرس السابقة باقية (إجازته المقبولة)', await T.waitForFunction(() => document.querySelector('#table-leaves-history tbody').innerText.includes('مقبول'), null, { timeout: 10000 }).then(() => true, () => false));
await T.click('.nav-item[data-view="home"]');
ok('قائمة المستخدمين لا تعرض حساب الدخول الجديد كمستخدم آخر', (await A.locator('tr[data-action="edit-user"]:has-text("mohamed")').count()) === 1);

/* ---------- إعادة الفتح بدون إنترنت ---------- */
await T.ctx.setOffline(true);
await T.reload();
await T.waitForSelector('#app-content', { state: 'visible', timeout: 15000 }).catch(() => {});
await T.click('[data-view="reports"]').catch(() => {}); await wait(1200);
ok('إعادة فتح التطبيق بدون إنترنت: الجلسة والبيانات محفوظة', await T.isVisible('#app-content') && (await T.textContent('#visible-student-count')).includes('4'), await T.textContent('#visible-student-count').catch(() => ''));
await T.screenshot({ path: OUT + 'e2e-teacher-offline.png' });

ok('لا أخطاء JavaScript (المدير)', A.errors.length === 0, JSON.stringify(A.errors.slice(0, 5)));
ok('لا أخطاء JavaScript (المدرس)', T.errors.filter(e => !/offline|unavailable|Could not reach/i.test(e)).length === 0, JSON.stringify(T.errors.slice(0, 5)));

console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
