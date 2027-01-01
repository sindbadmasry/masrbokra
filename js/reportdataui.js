/* =========================================================
   شاشة «بيانات التقرير في Excel»: التصدير، ومعاينة الاستيراد، ثم الحفظ
   ========================================================= */
import * as DB from './data.js';
import { buildDashboard, isCadre } from './logic.js';
import { buildReportAnalytics } from './reportlogic.js';
import { buildDataWorkbook, fileRange, planImport, applyOps } from './reportdata.js';
import { readXlsx } from './finance/importer.js';
import { deliverXlsx } from './xlsxpreview.js';

const $ = (id) => document.getElementById(id);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function initReportData(ctx) {
  const { esc } = ctx;
  let plan = null;
  const year = () => ctx.getLocalToday().slice(0, 4);
  const sel = $('rd-year');
  sel.innerHTML = Array.from({ length: 5 }, (_, i) => +year() - i).map(y => `<option>${y}</option>`).join('');

  const save = (data, name, type) => { const url = URL.createObjectURL(new Blob([data], { type })), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); };
  const users = () => (ctx.getRaw().users || []).filter(u => u.active !== false);
  /** من الخادم دائماً: المقارنة ببيانات ناقصة من ذاكرة الجهاز قد تكرر السجلات */
  async function load(start, end) {
    if (navigator.onLine === false) throw new Error('يحتاج اتصالاً بالإنترنت');
    const [a, p] = await Promise.all([DB.fetchAttendance(start, end, { timeout: 30000 }), DB.fetchPerformance(start, end, { timeout: 30000 })]), raw = ctx.getRaw();
    if (a.fromCache || p.fromCache) throw new Error('تعذر قراءة آخر البيانات من الخادم. تحقق من الاتصال ثم أعد المحاولة.');
    return { students: raw.students || [], attendance: a.rows, performance: p.rows, activities: raw.activities || [], leaves: (raw.leaves || []).filter(l => l.date >= start && l.date <= end) };
  }
  const programs = (db) => [...new Set([...ctx.programNames(), ...db.attendance.flatMap(r => Array.isArray(r.programs) ? r.programs : []), ...db.performance.map(r => r.program), ...db.activities.map(r => r.program)])].filter(Boolean);
  const busy = async (fn) => { if (!ctx.isAdmin()) return; ctx.showLoader(true); try { await fn(); } catch (e) { ctx.toast(e.code ? DB.translateError(e) : e.message || 'حدث خطأ', 'error'); } ctx.showLoader(false); };

  const numbers = (db, start, end) => {
    const data = buildDashboard({ ...db, users: ctx.getRaw().users || [], start, end, me: ctx.me(), today: ctx.getLocalToday() });
    const A = buildReportAnalytics({ data, start, end, activities: db.activities, performance: db.performance, isCadre });
    return [['الطلاب المسجلون', A.kpis.registered], ['المستفيدون', A.kpis.beneficiaries], ['نسبة الوصول %', A.kpis.reach], ['إجمالي مرات الحضور', A.kpis.attendances], ['أيام العمل', A.kpis.workingDays], ['متوسط الحضور اليومي', A.kpis.avgDaily], ['أنشطة المنهج المنفذة', A.curriculum.done], ['قصص النجاح', A.stories.length]];
  };
  const table = (head, rows) => `<div class="table-container"><table class="office-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const issues = (title, list, cls = '') => list.length ? `<div class="fin-note warn ${cls}"><b>${title}</b><ul>${list.slice(0, 60).map(x => `<li>${esc(x.sheet)} — سطر ${x.row}: ${esc(x.text || x.label)}</li>`).join('')}</ul>${list.length > 60 ? `<p>و${list.length - 60} أخرى.</p>` : ''}</div>` : '';

  function preview(p) {
    const n = p.ops.length, verb = { add: 'إضافة', update: 'تعديل', delete: 'حذف' }, del = p.ops.filter(o => o.op === 'delete').length;
    $('office-modal-body').innerHTML = `<h3 class="fin-kpi-title">مراجعة ملف البيانات</h3>
      <p class="muted-note">الفترة من ${p.start} إلى ${p.end}. لم يُحفظ شيء بعد.</p>
      ${table(['الورقة', 'جديد', 'تعديل', 'حذف', 'بلا تغيير'], p.sheets.map(s => [esc(s.name), s.add || '-', s.update || '-', s.remove ? `<b class="neg">${s.remove}</b>` : '-', s.same]))}
      ${issues('أسطر بها أخطاء ولن تُحفظ. صححها في الملف ثم استورده مرة أخرى:', p.errors, 'rd-errors')}
      ${issues('تغيرت في البرنامج بعد تصدير الملف ولن تُستبدل. صدّر ملفاً جديداً لتعديلها:', p.conflicts, 'rd-conflicts')}
      ${n ? `<h4>أثر التغييرات على أرقام التقرير</h4>${table(['الرقم', 'الآن', 'بعد الحفظ'], p.before.map(([l, v], i) => [l, v, p.after[i][1] === v ? v : `<b>${p.after[i][1]}</b>`]))}
      <details class="fin-more"><summary>كل التغييرات (${n})</summary><div><ul class="rd-changes">${p.ops.slice(0, 400).map(o => `<li><b class="${o.op === 'delete' ? 'neg' : ''}">${verb[o.op]}</b> ${esc(p.sheets.find(s => s.col === o.col).one)}: ${esc(o.label)}</li>`).join('')}</ul>${n > 400 ? `<p class="muted-note">تظهر أول 400.</p>` : ''}</div></details>
      <p class="muted-note">عند الحفظ تُنزَّل نسخة احتياطية أولاً، ويُسجل كل تغيير باسمك في سجل التعديلات.</p>
      <button class="btn ${del ? 'btn-danger' : 'btn-success'}" data-action="rd-save"><i class="fas fa-check"></i> حفظ ${n} تغيير في البرنامج${del ? ` (منها ${del} حذف)` : ''}</button>` : '<p class="fin-note">لا توجد تغييرات صالحة للحفظ في هذا الملف.</p>'}`;
    ctx.openModal('office-modal');
    $('office-modal-body').parentElement.scrollTop = 0;
  }

  $('rd-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    busy(async () => {
      const sheets = await readXlsx(await file.arrayBuffer()), { start, end } = fileRange(sheets), db = await load(start, end);
      const p = planImport(sheets, db, { users: users(), programs: programs(db), today: ctx.getLocalToday() });
      plan = Object.assign(p, { start, end, before: numbers(db, start, end), after: numbers(applyOps(db, p.ops), start, end) });
      preview(plan);
    }).then(() => { e.target.value = ''; });
  });

  ctx.registerActions({
    'rd-export': () => busy(async () => {
      const y = sel.value, start = `${y}-01-01`, end = `${y}-12-31`, db = await load(start, end);
      const bytes = buildDataWorkbook(db, { start, end, users: users(), programs: programs(db), exportedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') }), name = `بيانات التقرير السنوي ${y}.xlsx`;
      if (deliverXlsx(bytes, name, () => save(bytes, name, XLSX))) ctx.toast('تم تنزيل ملف البيانات', 'success');
    }),
    'rd-import': () => { if (ctx.isAdmin()) $('rd-file').click(); },
    'rd-save': (el) => {
      if (!plan) return;
      const p = plan, del = p.ops.filter(o => o.op === 'delete').length;
      if (del && !confirm(`سيُحذف ${del} سجل نهائياً من البرنامج. متابعة؟`)) return;
      plan = null; el.disabled = true;
      busy(async () => {
        let done = 0;
        try {
          save(JSON.stringify(await DB.exportBackup()), `masrbokra-backup-${ctx.getLocalToday()}-before-excel.json`, 'application/json');
          await DB.applyReportData(ctx.me(), p.ops, n => { done = n; });
          ctx.toast(`تم حفظ ${p.ops.length} تغيير في البرنامج`, 'success');
        } catch (e) { throw new Error(`حُفظ ${done} من ${p.ops.length}. ${e.code ? DB.translateError(e) : e.message}. استورد نفس الملف مرة أخرى لإكمال الباقي.`); } finally { ctx.closeModal('office-modal'); }
      });
    }
  });
}
