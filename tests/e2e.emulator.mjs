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

/* ---------- الطلاب ---------- */
await A.click('[data-view="admin"]');
await A.click('[data-action="new-student"]', { timeout: 5000 });
await A.fill('#se-id', '1'); await A.fill('#se-name', 'أحمد علي'); await A.fill('#se-phone', '01012345678');
await A.click('[data-action="save-student"]');
await wait(800);
const csvPath = OUT + 'students.csv';
fs.writeFileSync(csvPath, '﻿الكود,الاسم,الفترة,التصنيف\n2,سارة,مسائي,كادر\n3,علي,صباحي,طالب\n');
const [chooser] = await Promise.all([A.waitForEvent('filechooser'), A.click('[data-action="import-students"]')]);
await chooser.setFiles(csvPath);
await wait(1500);
ok('إضافة واستيراد الطلاب', (await A.textContent('#admin-students-count')).trim() === '3', await A.textContent('#admin-students-count'));

/* ---------- مستخدم مدرس ---------- */
await A.click('[data-tab="users"]');
await A.click('[data-action="new-user"]');
await A.fill('#ue-name', 'محمد'); await A.fill('#ue-username', 'mohamed'); await A.fill('#ue-password', 'teach1'); await A.fill('#ue-balance', '15');
await A.click('[data-action="save-user"]');
await A.waitForFunction(() => document.querySelectorAll('#table-admin-users tbody tr').length === 2, null, { timeout: 15000 }).catch(() => {});
ok('إنشاء حساب مدرس بدون خروج المدير', (await A.locator('#table-admin-users tbody tr').count()) === 2 && (await A.textContent('#display-name')) === 'المدير');

/* ---------- تسجيل الحضور (متصل) ---------- */
await A.click('[data-view="home"]');
await A.fill('#search-student-name', 'سار');
await A.click('[data-action="pick-student"]');
await A.fill('#att-student-ids', (await A.inputValue('#att-student-ids')) + ' 1');
await A.click('#prog-chips .chip >> nth=0');
await A.click('[data-action="submit-attendance"]');
await wait(1700);
ok('حفظ الحضور على الخادم', /بنجاح/.test(await toastText(A)), await toastText(A));
await A.click('[data-view="reports"]');
await wait(600);
ok('التقرير يتحدث لحظياً', (await A.textContent('#visible-student-count')).includes('2'), await A.textContent('#visible-student-count'));

/* ---------- بدون إنترنت ---------- */
await A.ctx.setOffline(true);
await A.evaluate(() => window.dispatchEvent(new Event('offline')));
await A.click('[data-view="home"]');
await A.fill('#att-student-ids', '3');
await A.click('#prog-chips .chip >> nth=1');
await A.click('[data-action="submit-attendance"]');
await wait(1900);
ok('بدون إنترنت: يحفظ على الجهاز', /على الجهاز/.test(await toastText(A)), await toastText(A));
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
await T.click('[data-view="reports"]'); await wait(800);
ok('المدرس يرى الحضور الذي سجله المدير (بما فيه المرفوع بعد عودة الاتصال)', (await T.textContent('#visible-student-count')).includes('3'), await T.textContent('#visible-student-count'));

/* ---------- الإجازات لحظياً ---------- */
await T.click('[data-view="leaves"]');
await T.click('#teacher-leave-btn');
await T.fill('#req-leave-date', '2026-12-20');
await T.click('[data-action="submit-leave-request"]');
await wait(1500);
await A.waitForFunction(() => document.getElementById('header-pending-count').textContent.trim() === '1', null, { timeout: 10000 }).catch(() => {});
ok('المدير يستلم الطلب لحظياً', (await A.textContent('#header-pending-count')).trim() === '1', await A.textContent('#header-pending-count'));
await A.click('[data-view="leaves"]');
await A.click('[data-action="manage-leave"][data-status="Approved"]');
await T.waitForFunction(() => document.querySelector('#table-leaves-history tbody').innerText.includes('مقبول'), null, { timeout: 10000 }).catch(() => {});
ok('المدرس يرى القبول لحظياً', (await T.textContent('#table-leaves-history tbody')).includes('مقبول'));

/* ---------- رصيد الإجازات ---------- */
await T.click('[data-view="home"]');
await T.click('#my-info-btn');
await wait(400);
ok('رصيد المدرس = 15 - 1 عارضة', (await T.textContent('#tp-balance')).trim() === '14', await T.textContent('#tp-balance'));
await T.keyboard.press('Escape');

/* ---------- التقرير الشامل ---------- */
await A.click('[data-view="general"]');
await A.click('[data-action="generate-report"]');
await wait(1200);
ok('التقرير الشامل', (await A.textContent('#smart-report-content')).includes('مقدمة عامة'));
await A.screenshot({ path: OUT + 'e2e-report.png' });

/* ---------- إعادة الفتح بدون إنترنت ---------- */
await T.ctx.setOffline(true);
await T.reload();
await T.waitForSelector('#app-content', { state: 'visible', timeout: 15000 }).catch(() => {});
await T.click('[data-view="reports"]').catch(() => {}); await wait(1200);
ok('إعادة فتح التطبيق بدون إنترنت: الجلسة والبيانات محفوظة', await T.isVisible('#app-content') && (await T.textContent('#visible-student-count')).includes('3'), await T.textContent('#visible-student-count').catch(() => ''));
await T.screenshot({ path: OUT + 'e2e-teacher-offline.png' });

ok('لا أخطاء JavaScript (المدير)', A.errors.length === 0, JSON.stringify(A.errors.slice(0, 5)));
ok('لا أخطاء JavaScript (المدرس)', T.errors.filter(e => !/offline|unavailable|Could not reach/i.test(e)).length === 0, JSON.stringify(T.errors.slice(0, 5)));

console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
