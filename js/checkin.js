/* =========================================================
   تسجيل حضور المدرسين بالموقع (زر البصمة)
   - زر البصمة وحده في منتصف أعلى الرئيسية: داخل نطاق مكان العمل يُسجَّل
     فوراً وتظهر رسالة بالتسجيل، وخارجه تظهر رسالة طلب التسجيل من الإدارة
     ويُرسل الطلب بالموقع (وسبب اختياري) للموافقة.
   - المدير: تحديد مكان العمل والنطاق، وطلبات الحضور المعلقة (قبول / رفض)، والسجل.
   قواعد الأمان تعيد التحقق من المسافة على الخادم.
   ========================================================= */
import * as DB from './data.js';
import * as C from './checkinlogic.js';

let ctx = null, me = null;
let workplace = null, checkins = [], known = null, calendar = [];
const unsubs = [];
const UI = { from: '', to: '', search: '' };
const $ = (id) => document.getElementById(id);

const isAdmin = () => me && me.role === 'Admin';
const nowTime = () => new Date().toTimeString().slice(0, 5);
const todayRec = () => checkins.find(c => c.uid === me.uid && c.date === ctx.getLocalToday());
/** التسجيل بدون إنترنت (يحفظ على الهاتف ويُرفع عند الاتصال) مفعّل من الإعدادات */
const offlineOk = () => C.offlineEnabled(workplace);
const SAVED_LOCAL = `لا يوجد اتصال بالإنترنت الآن، فحُفظ على هاتفك وسيُرفع تلقائياً عند عودة الاتصال (خلال ${C.OFFLINE_DAYS} أيام). افتح التطبيق عند وجود الإنترنت ولا تسجّل الخروج قبل رفعه.`;

export function initCheckin(context) {
  ctx = context;
  ctx.registerActions({
    'ci-checkin': () => checkIn(),
    'fp-go-workplace': () => { ctx.closeModal('fp-result-modal'); ctx.switchView('checkins'); },
    'ci-send-request': () => sendRequest(),
    'ci-open': () => ctx.switchView('checkins'),
    'ci-decide': (el) => decide(el.dataset.id, el.dataset.status),
    'ci-wp-here': () => workplaceFromHere(),
    'ci-wp-save': () => saveWorkplaceForm(),
    'wk-save-shifts': () => saveShifts(),
    'wk-save-schedule': (el) => saveSchedule(el.dataset.uid),
    'wk-add-day': () => addCalendarDay(),
    'wk-del-day': (el) => { if (confirm('حذف هذا اليوم من التقويم؟')) DB.deleteCalendarDay(el.dataset.id).then(() => ctx.toast('تم الحذف', 'success')).catch(e => ctx.toast(e.message, 'error')); },
    'wk-aud': () => { $('wk-aud-list').classList.toggle('hidden', $('wk-aud').value !== 'some'); },
    'ci-filter': () => { UI.from = $('ci-from').value; UI.to = $('ci-to').value; UI.search = $('ci-search').value.trim(); renderView(); }
  });
}

export function startCheckin(user) {
  stopCheckin();
  me = user;
  known = null;
  backfilled = false;
  unsubs.push(DB.watchWorkplace(w => { workplace = w; render(); ctx.onWorkplace && ctx.onWorkplace(); }, (m) => console.warn('workplace', m)));
  unsubs.push(DB.watchCalendar(rows => { calendar = rows; ctx.onCalendar && ctx.onCalendar(rows); renderWork(); }, (m) => console.warn('calendar', m)));
  unsubs.push(DB.watchCheckins(me, rows => { notifyChanges(rows); checkins = rows; ctx.onCheckins(rows); backfillPresence(rows); render(); }, (m) => console.warn('checkins', m)));
  render();
}

export function stopCheckin() {
  while (unsubs.length) unsubs.pop()();
  checkins = []; workplace = null; calendar = [];
}

/** مواعيد الفترتين (من الإعدادات) والتقويم، لحساب الغياب والتأخير */
export const currentShifts = () => (workplace && workplace.shifts) || C.DEFAULT_SHIFTS;
export const currentCalendar = () => calendar;

/** المدير: سجلات معتمدة قبل ميزة «الحاضرين» تحتاج سجل «حاضر» (مرة لكل جلسة) */
let backfilled = false;
function backfillPresence(rows) {
  if (backfilled || !isAdmin()) return;
  backfilled = true;
  const recent = rows.filter(r => r.status === 'Approved' && r.date >= addDays(ctx.getLocalToday(), -45));
  if (recent.length) DB.ensurePresence(recent).catch(e => console.warn('presence', e));
}
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };

/** مكان العمل الحالي (لتفعيل شرط حضور المدرسين في كشف الحضور) */
export const currentWorkplace = () => (C.validWorkplace(workplace) ? workplace : null);

export const pendingCheckins = () => (isAdmin() ? checkins.filter(c => c.status === 'Pending').length : 0);
/** للجرس: طلبات الحضور المعلقة + من اختير في كشف بدون إنترنت ولم يسجل حضوره */
export const checkinAlerts = () => pendingCheckins() + unverified().length;

function notifyChanges(rows) {
  const next = new Map(rows.map(r => [r._id, r.status]));
  if (known) {
    rows.forEach(r => {
      const before = known.get(r._id);
      if (isAdmin() && r.status === 'Pending' && before !== 'Pending' && r.uid !== me.uid) {
        ctx.notify('طلب تسجيل حضور من خارج المكان', `${r.name} — ${r.time || ''} (${r.lat != null ? 'يبعد ' + C.distanceText(r.distance) : 'بدون موقع'})`);
      }
      if (!isAdmin() && r.uid === me.uid && before === 'Pending' && r.status !== 'Pending') {
        ctx.notify('تم الرد على طلب الحضور', `${ctx.fmtDate(r.date)}: ${r.status === 'Approved' ? 'تم قبول الحضور ✅' : 'مرفوض ❌'}`);
      }
    });
  }
  known = next;
}

/* ---------------- الموقع ---------------- */

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('الجهاز أو المتصفح لا يدعم تحديد الموقع'));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy || 0) }),
      err => reject(new Error(err.code === 1
        ? 'لم يُسمح للتطبيق بمعرفة موقعك. اسمح بالموقع من إعدادات المتصفح ثم أعد المحاولة.'
        : 'تعذر تحديد موقعك الآن. تأكد من تشغيل الموقع (GPS) وأعد المحاولة.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}

/** إخفاء رسالة «جاري تحديد موقعك» حتى لا تغطي نافذة النتيجة */
function clearToast() { const t = document.getElementById('toast'); if (t) t.className = 'toast'; }

/** رسالة نتيجة البصمة: ok تم التسجيل، wait بانتظار الموافقة، info / error تنبيه */
function showResult(type, title, text, { meta = '', actions = '' } = {}) {
  clearToast();
  const icons = { ok: 'fa-check', wait: 'fa-hourglass-half', info: 'fa-circle-info', error: 'fa-triangle-exclamation' };
  $('fp-res-hero').className = 'fp-hero ' + type;
  $('fp-res-hero').innerHTML = `<i class="fas ${icons[type] || icons.info}"></i>`;
  $('fp-res-title').textContent = title;
  $('fp-res-text').innerHTML = text;
  $('fp-res-meta').innerHTML = meta;
  $('fp-res-meta').classList.toggle('hidden', !meta);
  $('fp-res-actions').innerHTML = actions || '<button class="btn btn-primary" data-action="close-modal">تم</button>';
  ctx.openModal('fp-result-modal');
}

/** حالة زر البصمة أثناء تحديد الموقع */
function fpBusy(on) {
  const b = $('fp-btn');
  if (!b) return;
  $('fp-panel').classList.toggle('is-busy', on);
  b.disabled = on;
  if (on) $('fp-status-sub').textContent = 'جاري تحديد موقعك...';
  else renderFp();
}

let checking = false;
/** الضغط على البصمة: داخل مكان العمل ⇐ يُسجّل الحضور، خارجه ⇐ طلب من الإدارة للموافقة */
async function checkIn() {
  if (checking) return;
  const rec = todayRec();
  if (rec && rec.status === 'Approved') {
    return showResult('ok', 'حضورك مسجّل اليوم', `سُجّل حضورك الساعة <b dir="ltr">${ctx.esc(rec.time)}</b>${rec.inside ? '' : ' بموافقة الإدارة'}.`,
      { meta: `<span><i class="fas fa-calendar-day"></i> ${ctx.esc(ctx.fmtDate(rec.date))}</span>` });
  }
  if (!navigator.onLine && !offlineOk()) return showResult('error', 'لا يوجد اتصال بالإنترنت', 'تسجيل الحضور يحتاج اتصالاً بالإنترنت. اتصل ثم اضغط البصمة مرة أخرى.');
  if (!C.validWorkplace(workplace)) {
    if (isAdmin()) {
      return showResult('info', 'حدد مكان العمل أولاً', 'لم يُحدد مكان العمل بعد. حدده مرة واحدة ليبدأ تسجيل الحضور بالبصمة.',
        { actions: '<button class="btn btn-primary" data-action="fp-go-workplace"><i class="fas fa-location-dot"></i> تحديد مكان العمل</button><button class="btn btn-outline" data-action="close-modal">لاحقاً</button>' });
    }
    return openRequest(null, { error: 'لم تحدد الإدارة مكان العمل بعد.' });
  }
  checking = true;
  fpBusy(true);
  let pos;
  try { pos = await getPosition(); }
  catch (e) { checking = false; fpBusy(false); return openRequest(null, { error: e.message }); }
  const loc = C.locate(pos, workplace);
  if (!loc.inside) { checking = false; fpBusy(false); return openRequest(Object.assign({}, pos, loc)); }
  try {
    const time = nowTime();
    const res = await DB.submitCheckin(me, { date: ctx.getLocalToday(), time, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, distance: loc.distance, inside: true }, navigator.onLine ? 10000 : 1500);
    const local = res === 'local';
    showResult('ok', local ? 'تم تسجيل حضورك على هاتفك' : 'تم تسجيل حضورك',
      `سُجّل حضورك الساعة <b dir="ltr">${time}</b> من داخل ${ctx.esc(workplace.name || 'مكان العمل')}.${local ? `<br><span class="fp-local"><i class="fas fa-wifi"></i> ${SAVED_LOCAL}</span>` : ''}`,
      { meta: `<span><i class="fas fa-location-dot"></i> على بعد ${C.distanceText(loc.distance)}</span><span><i class="fas fa-bullseye"></i> دقة الموقع ${pos.accuracy} م</span>` });
  } catch (e) { showResult('error', 'تعذر تسجيل الحضور', ctx.esc(e.message)); }
  checking = false;
  fpBusy(false);
}

/* ---------------- طلب من خارج المكان ---------------- */

let requestPos = null;
function openRequest(pos, { error = '' } = {}) {
  clearToast();
  const rec = todayRec();
  if (rec && rec.status === 'Approved') return checkIn();
  requestPos = pos;
  const known = !!(pos && pos.known);
  const prev = rec && rec.status === 'Pending'
    ? `<p class="fp-prev"><i class="fas fa-hourglass-half"></i> لديك طلب سابق اليوم (الساعة ${ctx.esc(rec.time)}) بانتظار موافقة الإدارة، ويمكنك تحديثه بموقعك الحالي.</p>` : '';
  $('ci-req-msg').innerHTML = known
    ? `أنت <b>خارج نطاق مكان العمل</b> وتبعد عنه حوالي <b>${C.distanceText(pos.distance)}</b>.<br>
      يمكنك إرسال طلب تسجيل الحضور للإدارة بموقعك الحالي للموافقة عليه، ويصلك إشعار بالرد.${prev}`
    : `${ctx.esc(error || 'تعذر تحديد موقعك.')}<br>يمكنك إرسال طلب تسجيل الحضور للإدارة بدون موقع للموافقة عليه، مع ذكر السبب.${prev}`;
  $('ci-req-note').value = rec && rec.note ? rec.note : '';
  $('ci-req-note').placeholder = known ? 'السبب (اختياري): مثلاً مأمورية في ...' : 'السبب (مطلوب): مثلاً مأمورية في ...';
  $('ci-req-note').dataset.required = known ? '' : '1';
  ctx.openModal('checkin-modal');
}

async function sendRequest() {
  const note = $('ci-req-note').value.trim();
  if ($('ci-req-note').dataset.required && !note) return ctx.toast('اكتب سبب الطلب', 'warning');
  if (!navigator.onLine && !offlineOk()) return ctx.toast('إرسال الطلب يحتاج اتصالاً بالإنترنت', 'warning');
  const p = requestPos && Number.isFinite(requestPos.lat) ? requestPos : null;
  ctx.showLoader(true);
  try {
    const res = await DB.submitCheckin(me, {
      date: ctx.getLocalToday(), time: nowTime(), note, inside: false,
      lat: p ? +p.lat.toFixed(6) : null, lng: p ? +p.lng.toFixed(6) : null, accuracy: p ? p.accuracy : null, distance: p && p.known ? p.distance : null
    }, navigator.onLine ? 10000 : 1500);
    ctx.closeModal('checkin-modal');
    const local = res === 'local';
    showResult('wait', local ? 'حُفظ طلبك على هاتفك' : 'تم إرسال طلبك للإدارة',
      local ? `طلب تسجيل حضورك ${SAVED_LOCAL.replace('فحُفظ', 'فحُفظ الطلب')}` : 'طلب تسجيل حضورك بانتظار موافقة الإدارة، وسيصلك إشعار عند الرد.',
      { meta: `<span><i class="fas fa-clock"></i> <b dir="ltr">${nowTime()}</b></span>${p && p.known ? `<span><i class="fas fa-location-dot"></i> على بعد ${C.distanceText(p.distance)} من مكان العمل</span>` : '<span><i class="fas fa-location-dot"></i> بدون موقع</span>'}` });
  } catch (e) { ctx.toast(e.message, 'error'); }
  ctx.showLoader(false);
}

/* ---------------- المدير ---------------- */

async function decide(id, status) {
  const r = checkins.find(c => c._id === id);
  if (!r) return;
  if (status === 'Rejected' && !confirm(`رفض طلب حضور ${r.name} يوم ${ctx.fmtDate(r.date)}؟`)) return;
  try { await DB.decideCheckin(me, r, status); ctx.toast(status === 'Approved' ? 'تم قبول الحضور' : 'تم رفض الطلب', 'success'); }
  catch (e) { ctx.toast(e.message, 'error'); }
}

async function workplaceFromHere() {
  ctx.showLoader(true, 'جاري تحديد موقعك...');
  try {
    const p = await getPosition();
    $('ci-wp-coords').value = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
    ctx.toast(`تم تحديد موقعك (بدقة ${p.accuracy} م). اضغط «حفظ مكان العمل».`, p.accuracy > 100 ? 'warning' : 'success');
  } catch (e) { ctx.toast(e.message, 'error'); }
  ctx.showLoader(false);
}

async function saveWorkplaceForm() {
  const ll = C.parseLatLng($('ci-wp-coords').value);
  if (!ll) return ctx.toast('اكتب الإحداثيات (مثل 29.95123, 31.25456) أو الصق رابط الموقع من خرائط جوجل، أو اضغط «موقعي الحالي»', 'warning');
  const w = C.workplaceData({ lat: ll.lat, lng: ll.lng, radius: +$('ci-wp-radius').value, name: $('ci-wp-name').value });
  // من هذا اليوم لا يُختار في كشف الحضور إلا المدرس الذي سُجّل حضوره
  w.startDate = (workplace && workplace.startDate) || ctx.getLocalToday();
  if (!C.validWorkplace(w)) return ctx.toast(`النطاق من ${C.MIN_RADIUS} إلى ${C.MAX_RADIUS} متر`, 'warning');
  try { await DB.saveWorkplace(me, w); ctx.toast('تم حفظ مكان العمل', 'success'); }
  catch (e) { ctx.toast(e.message, 'error'); }
}

/* ---------------- العرض ---------------- */

export function render() {
  if (!me || !ctx) return;
  renderFp();
  renderView();
  renderWork();
  ctx.onBadge(checkinAlerts());
}

/** يُستدعى عند تغير كشوف الحضور: يعيد الرسم فقط إذا تغيرت قائمة غير المتحقق منهم */
let unvKey = '';
export function refreshUnverified() {
  if (!me || !isAdmin()) return;
  const key = JSON.stringify(unverified());
  if (key !== unvKey) { unvKey = key; render(); }
}

/** المدير: من اختير في كشف أُخذ بدون إنترنت ولا يوجد له حضور معتمد بالبصمة */
const unverified = () => (isAdmin() && ctx.getAttendance ? C.unverifiedTeachers(ctx.getAttendance(), checkins, ctx.getUsers()) : []);

/** البصمة في وسط الرئيسية: لونها ونصها حسب حضور اليوم، ومؤشر الحالة أعلى الواجهة */
function renderFp() {
  const panel = $('fp-panel');
  if (!panel || checking) return;
  const rec = todayRec();
  const ok = C.validWorkplace(workplace);
  const st = rec ? rec.status : (ok ? 'none' : 'off');
  panel.classList.remove('is-done', 'is-pending', 'is-rejected', 'is-off', 'is-ready', 'is-busy');
  panel.classList.add({ Approved: 'is-done', Pending: 'is-pending', Rejected: 'is-rejected', none: 'is-ready', off: 'is-off' }[st]);
  const time = rec ? `<b dir="ltr">${ctx.esc(rec.time || '')}</b>` : '';
  const adminOff = st === 'off' && isAdmin();
  const [title, sub] = {
    Approved: ['حضورك مسجّل', rec && rec._pending ? `الساعة ${time} · على هاتفك، يُرفع عند الاتصال` : `الساعة ${time}${rec && !rec.inside ? ' بموافقة الإدارة' : ''}`],
    Pending: ['بانتظار الموافقة', rec && rec._pending ? `الساعة ${time} · يُرسل عند الاتصال` : `أُرسل الساعة ${time}`],
    Rejected: ['رُفض طلب اليوم', 'اضغط للمحاولة مجدداً'],
    none: ['سجّل حضورك', 'اضغط البصمة داخل مقر العمل'],
    off: adminOff ? ['البصمة غير مفعّلة', 'حدد مكان العمل أولاً'] : ['سجّل حضورك', 'اضغط البصمة لإرسال طلبك']
  }[st];
  $('fp-status-title').textContent = title;
  $('fp-status-sub').innerHTML = sub;
  $('fp-btn').setAttribute('aria-label', `تسجيل الحضور بالبصمة: ${title}`);
  const pill = $('hx-status');
  if (pill) {
    const [cls, text] = {
      Approved: ['done', 'حاضر اليوم'], Pending: ['pending', 'حضورك بانتظار الموافقة'], Rejected: ['rejected', 'رُفض طلب حضورك'],
      none: ['none', 'لم تسجّل حضورك بعد'], off: adminOff ? ['off', 'البصمة غير مفعّلة'] : ['none', 'لم تسجّل حضورك بعد']
    }[st];
    pill.className = 'hx-status st-' + cls;
    $('hx-status-text').textContent = text;
  }
}

function statusBadge(s) {
  const cls = s === 'Approved' ? 'bg-approved' : s === 'Rejected' ? 'bg-rejected' : 'bg-pending';
  return `<span class="badge ${cls}">${C.STATUS_LABELS[s] || s}</span>`;
}

function where(r) {
  if (r.lat == null) return '<span class="text-muted">بدون موقع</span>';
  const label = r.inside ? 'داخل المكان' : `يبعد ${C.distanceText(r.distance)}`;
  return `<a href="${C.mapLink(r.lat, r.lng)}" target="_blank" rel="noopener"><i class="fas fa-map-location-dot"></i> ${label}</a>${r.accuracy ? ` <small class="text-muted">(±${r.accuracy} م)</small>` : ''}`;
}

function renderView() {
  const root = $('checkins-root');
  if (!root) return;
  const esc = ctx.esc;
  const mine = !isAdmin();
  const pending = C.sortCheckins(checkins.filter(c => c.status === 'Pending'));
  const term = UI.search;
  const log = C.sortCheckins(checkins.filter(c => c.status !== 'Pending'
    && (!UI.from || c.date >= UI.from) && (!UI.to || c.date <= UI.to)
    && (!term || String(c.name || '').includes(term))));
  const late = (r) => {
    const at = C.uploadedLate(r);
    return at ? `<small class="ci-offline" title="سُجّل على الهاتف بدون إنترنت ورُفع لاحقاً"><i class="fas fa-wifi"></i> بدون إنترنت · رُفع ${esc(new Date(at).toLocaleString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</small>`
      : r._pending ? '<small class="ci-offline"><i class="fas fa-wifi"></i> على الجهاز، لم يُرفع بعد</small>' : '';
  };
  const row = (r, actions) => `<tr><td style="font-weight:700;">${esc(r.name)}</td><td>${esc(ctx.fmtDate(r.date))}</td><td>${esc(r.time || '')}${late(r)}</td>
    <td>${where(r)}</td><td style="text-align:right;">${esc(r.note || '')}</td><td>${actions}</td></tr>`;
  const head = '<thead><tr><th>المدرس</th><th>التاريخ</th><th>الوقت</th><th>الموقع</th><th>السبب</th><th></th></tr></thead>';

  const wp = C.validWorkplace(workplace) ? workplace : null;
  const wpCard = isAdmin() ? `
    <div class="card">
      <div class="card-title"><i class="fas fa-map-pin"></i> مكان العمل ونطاق الحضور</div>
      ${wp ? `<p class="muted-note">المحدد حالياً: ${esc(wp.name || 'مقر الجمعية')} — <a href="${C.mapLink(wp.lat, wp.lng)}" target="_blank" rel="noopener">${wp.lat}, ${wp.lng}</a> — نطاق ${wp.radius} متر</p>`
        : '<p class="ci-warn"><i class="fas fa-triangle-exclamation"></i> لم يُحدد مكان العمل بعد: كل محاولات الحضور ستصل كطلبات للموافقة.</p>'}
      <div class="ci-wp-form">
        <div class="input-group"><label for="ci-wp-name">الاسم</label><input id="ci-wp-name" class="input-field" value="${esc(wp ? wp.name : 'مقر الجمعية')}"></div>
        <div class="input-group"><label for="ci-wp-coords">الإحداثيات أو رابط خرائط جوجل</label>
          <div class="input-row"><input id="ci-wp-coords" class="input-field" dir="ltr" placeholder="29.95123, 31.25456" value="${wp ? `${wp.lat}, ${wp.lng}` : ''}">
          <button class="btn btn-outline" data-action="ci-wp-here"><i class="fas fa-location-crosshairs"></i> موقعي الحالي</button></div></div>
        <div class="input-group"><label for="ci-wp-radius">النطاق المسموح (متر)</label><input id="ci-wp-radius" type="number" min="${C.MIN_RADIUS}" max="${C.MAX_RADIUS}" class="input-field" value="${wp ? wp.radius : C.DEFAULT_RADIUS}"></div>
      </div>
      <button class="btn btn-primary" data-action="ci-wp-save"><i class="fas fa-save"></i> حفظ مكان العمل</button>
      <p class="muted-note">اضغط «موقعي الحالي» وأنت داخل مقر الجمعية. يُنصح بنطاق 100–200 متر لأن دقة الهاتف داخل المباني تتراوح بين 10 و50 متراً.</p>
    </div>` : '';

  const unv = unverified();
  const ST = { none: '<span class="badge bg-rejected">لم يسجل حضوره</span>', Pending: '<span class="badge bg-pending">طلب معلّق</span>', Rejected: '<span class="badge bg-rejected">طلبه مرفوض</span>' };
  const unvCard = unv.length ? `<div class="card ci-unv">
      <div class="card-title"><i class="fas fa-wifi"></i> اختيروا في كشوف بدون إنترنت ولم يُسجَّل حضورهم <span class="count-pill">${unv.length}</span></div>
      <p class="muted-note" style="margin-top:0;">كشوف حضور أولاد أُخذت بدون إنترنت فلم يُتحقق وقتها من حضور المدرسين. هؤلاء لا يوجد لهم حضور معتمد بالبصمة في نفس اليوم (لا يُحسبون حاضرين في المرتبات).</p>
      <div class="table-container"><table><thead><tr><th>المدرس</th><th>التاريخ</th><th>سجّل الكشف</th><th>الحالة</th></tr></thead><tbody>${unv.map(u => `<tr><td style="font-weight:700;">${esc(u.name)}</td><td>${esc(ctx.fmtDate(u.date))}</td><td>${esc(u.by)}</td><td>${ST[u.status] || ''}</td></tr>`).join('')}</tbody></table></div>
    </div>` : '';

  root.innerHTML = `
    ${unvCard}
    ${isAdmin() ? `<div class="card">
      <div class="card-title"><i class="fas fa-hourglass-half"></i> طلبات الحضور من خارج المكان <span class="count-pill">${pending.length}</span></div>
      <div class="table-container"><table>${head}<tbody>${pending.map(r => row(r, `<div class="ci-decide">
        <button data-action="ci-decide" data-id="${esc(r._id)}" data-status="Approved" aria-label="قبول" title="قبول"><i class="fas fa-check-circle" style="color:var(--success)"></i></button>
        <button data-action="ci-decide" data-id="${esc(r._id)}" data-status="Rejected" aria-label="رفض" title="رفض"><i class="fas fa-times-circle" style="color:var(--danger)"></i></button></div>`)).join('')
        || '<tr><td colspan="6" class="muted-note" style="padding:16px;">لا توجد طلبات معلقة</td></tr>'}</tbody></table></div>
    </div>` : pending.length ? `<div class="card"><div class="card-title"><i class="fas fa-hourglass-half"></i> طلباتي المعلقة</div>
      <div class="table-container"><table>${head}<tbody>${pending.map(r => row(r, statusBadge(r.status))).join('')}</tbody></table></div></div>` : ''}
    ${wpCard}
    <div class="card">
      <div class="card-title"><i class="fas fa-history"></i> ${mine ? 'سجل حضوري' : 'سجل الحضور'}</div>
      <div class="ci-filters">
        <input type="date" id="ci-from" class="input-field" value="${esc(UI.from)}" aria-label="من">
        <input type="date" id="ci-to" class="input-field" value="${esc(UI.to)}" aria-label="إلى">
        ${mine ? '<input type="hidden" id="ci-search" value="">' : `<input type="search" id="ci-search" class="input-field" placeholder="اسم المدرس" value="${esc(UI.search)}">`}
        <button class="btn btn-outline btn-sm" data-action="ci-filter"><i class="fas fa-filter"></i> عرض</button>
      </div>
      <div class="table-container"><table>${head}<tbody>${log.slice(0, 300).map(r => row(r, statusBadge(r.status) + (isAdmin() && r.status === 'Rejected'
        ? ` <button class="icon-btn mini" data-action="ci-decide" data-id="${esc(r._id)}" data-status="Approved" title="قبول" aria-label="قبول"><i class="fas fa-check" style="color:var(--success)"></i></button>` : ''))).join('')
        || '<tr><td colspan="6" class="muted-note" style="padding:16px;">لا توجد سجلات</td></tr>'}</tbody></table></div>
    </div>`;
}

/* ================= الإعدادات ← نظام العمل (المدير) ================= */

async function saveShifts() {
  const v = (id) => $(id).value;
  const shifts = { morning: { start: v('wk-ms'), end: v('wk-me') }, evening: { start: v('wk-es'), end: v('wk-ee') } };
  if (Object.values(shifts).some(s => !s.start || !s.end || s.start >= s.end)) return ctx.toast('راجع المواعيد: البداية قبل النهاية لكل فترة', 'warning');
  if (shifts.morning.end > shifts.evening.start) return ctx.toast('الفترة المسائية تبدأ بعد نهاية الصباحية', 'warning');
  if (!C.validWorkplace(workplace)) return ctx.toast('حدد مكان العمل أولاً من الإدارية ← حضور المدرسين', 'warning');
  try { await DB.saveWorkplace(me, { shifts }); ['wk-ms', 'wk-me', 'wk-es', 'wk-ee'].forEach(id => delete $(id).dataset.dirty); ctx.toast('تم حفظ مواعيد العمل', 'success'); } catch (e) { ctx.toast(e.message, 'error'); }
}

async function saveOffline(el) {
  if (!C.validWorkplace(workplace)) { el.checked = C.offlineEnabled(workplace); return ctx.toast('حدد مكان العمل أولاً من الإدارية ← حضور المدرسين', 'warning'); }
  el.dataset.busy = '1';
  try {
    const res = await DB.saveWorkplace(me, { offlineCheckin: el.checked });
    ctx.toast(el.checked ? 'تم تفعيل التسجيل بدون إنترنت' : 'تم إيقاف التسجيل بدون إنترنت', res === 'local' ? 'warning' : 'success');
  } catch (e) { el.checked = !el.checked; ctx.toast(e.message, 'error'); }
  delete el.dataset.busy;
}

async function saveSchedule(uid) {
  const u = (ctx.getUsers() || []).find(x => x.uid === uid);
  if (!u) return;
  const days = [...document.querySelectorAll(`[data-wk-day="${uid}"]:checked`)].map(el => +el.value);
  const from = $('wk-from-' + uid).value || ctx.getLocalToday();
  if (!days.length && !confirm(`حفظ جدول بدون أيام لـ ${u.name}؟ لن يُطلب منه حضور إلا في الأيام الإضافية.`)) return;
  try {
    await DB.updateUserProfile(uid, { workSchedule: C.withSchedule(u.workSchedule, from, days) });
    ctx.toast(`تم حفظ جدول ${u.name}: ${C.scheduleText(days)} (من ${ctx.fmtDate(from)})`, 'success');
  } catch (e) { ctx.toast(e.message, 'error'); }
}

async function addCalendarDay() {
  const date = $('wk-date').value, type = $('wk-type').value, title = $('wk-title').value.trim();
  if (!date) return ctx.toast('اختر التاريخ', 'warning');
  if (!title) return ctx.toast('اكتب الوصف (مثلاً: اجتماع المدرسين، حفل نهاية العام، عطلة عيد)', 'warning');
  let audience = ['all'];
  if (type === 'extra' && $('wk-aud').value === 'some') {
    audience = [...document.querySelectorAll('#wk-aud-list input:checked')].map(el => el.value);
    if (!audience.length) return ctx.toast('اختر المدرسين المطلوبين', 'warning');
  }
  try {
    await DB.saveCalendarDay(me, { date, type, title, audience: type === 'extra' ? audience : ['all'] });
    $('wk-title').value = '';
    ctx.toast('تمت الإضافة للتقويم', 'success');
  } catch (e) { ctx.toast(e.message, 'error'); }
}

function renderWork() {
  const root = $('work-root');
  if (!root || !isAdmin()) return;
  const esc = ctx.esc;
  const sh = currentShifts();
  // النموذج يُرسم مرة (حتى لا تضيع اختيارات لم تُحفظ)، والتقويم والمواعيد تتحدث دائماً
  if (root.dataset.ready) {
    renderCalTable();
    const off = $('wk-offline');
    if (off && !off.dataset.busy) { off.checked = C.offlineEnabled(workplace); off.disabled = !C.validWorkplace(workplace); }
    $('wk-offline-warn') && $('wk-offline-warn').classList.toggle('hidden', C.validWorkplace(workplace));
    [['wk-ms', sh.morning.start], ['wk-me', sh.morning.end], ['wk-es', sh.evening.start], ['wk-ee', sh.evening.end]].forEach(([id, v]) => {
      const el = $(id); if (el && document.activeElement !== el && !el.dataset.dirty) el.value = v;
    });
    return;
  }
  if (!(ctx.getUsers() || []).length) return;
  root.dataset.ready = '1';
  const today = ctx.getLocalToday();
  const users = (ctx.getUsers() || []).filter(u => u.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
  const dayChips = (u) => {
    const cur = C.scheduleOn(u.workSchedule, today) || [];
    return C.ALL_WEEKDAYS.map(d => `<label class="wk-chip${C.WORK_WEEKDAYS.includes(d) ? '' : ' off-week'}"><input type="checkbox" data-wk-day="${esc(u.uid)}" value="${d}" ${cur.includes(d) ? 'checked' : ''}><span>${C.WEEKDAY_NAMES[d]}</span></label>`).join('');
  };
  const card = (u) => {
    const cur = C.scheduleOn(u.workSchedule, today);
    const initial = esc(String(u.name || '?').trim().charAt(0));
    return `<div class="wk-card" data-wk-card="${esc(u.uid)}">
      <div class="wk-card-head">
        <span class="wk-avatar">${initial}</span>
        <div class="wk-who"><b>${esc(u.name)}</b>
          <small class="wk-state ${cur ? '' : 'text-danger'}" id="wk-state-${esc(u.uid)}">${cur ? `${daysWord(cur.length)}: ${esc(C.scheduleText(cur))}` : 'لم يُحدد جدول'}</small></div>
      </div>
      <div class="wk-chips" role="group" aria-label="أيام عمل ${esc(u.name)}">${dayChips(u)}</div>
      <div class="wk-card-foot">
        <label class="wk-from">يسري من <input type="date" id="wk-from-${esc(u.uid)}" class="input-field" value="${today}"></label>
        <button class="btn btn-primary btn-sm" data-action="wk-save-schedule" data-uid="${esc(u.uid)}"><i class="fas fa-save"></i> حفظ</button>
      </div>
    </div>`;
  };
  root.innerHTML = `
    <div class="card">
      <div class="card-title"><i class="fas fa-wifi"></i> التسجيل بدون إنترنت</div>
      <label class="ap-switch"><input type="checkbox" id="wk-offline" ${C.offlineEnabled(workplace) ? 'checked' : ''} ${C.validWorkplace(workplace) ? '' : 'disabled'}> <span>السماح بتسجيل الحضور وأخذ الغياب عند انقطاع الإنترنت في الجمعية</span></label>
      <ul class="muted-note wk-offline-help">
        <li><b>البصمة:</b> الموقع (GPS) يعمل بدون إنترنت، فيُسجَّل حضور المدرس داخل المقر على هاتفه ويُرفع تلقائياً عند الاتصال خلال ${C.OFFLINE_DAYS} أيام، ويظهر لك في السجل بعلامة «بدون إنترنت» مع وقت الرفع، ويمكنك رفضه.</li>
        <li><b>كشف حضور الأولاد:</b> بدون إنترنت لا يمكن معرفة حضور الزملاء، فيُسمح باختيار أي مدرس، وعند الاتصال يطابق البرنامج ويظهر لك في الإدارية ← حضور المدرسين من اختير ولم يسجل حضوره.</li>
        <li>عند الإغلاق: لا يُسجَّل الحضور إلا مع وجود الإنترنت، ولا يُختار في الكشف إلا من سُجّل حضوره.</li>
      </ul>
      <p class="ci-warn ${C.validWorkplace(workplace) ? 'hidden' : ''}" id="wk-offline-warn"><i class="fas fa-triangle-exclamation"></i> حدد مكان العمل أولاً من الإدارية ← حضور المدرسين.</p>
    </div>

    <div class="card">
      <div class="card-title"><i class="fas fa-clock"></i> مواعيد العمل</div>
      <div class="wk-shifts">
        <div><b>الفترة الصباحية</b><div class="input-row"><label>من <input type="time" id="wk-ms" class="input-field" value="${esc(sh.morning.start)}"></label><label>إلى <input type="time" id="wk-me" class="input-field" value="${esc(sh.morning.end)}"></label></div></div>
        <div><b>الفترة المسائية</b><div class="input-row"><label>من <input type="time" id="wk-es" class="input-field" value="${esc(sh.evening.start)}"></label><label>إلى <input type="time" id="wk-ee" class="input-field" value="${esc(sh.evening.end)}"></label></div></div>
      </div>
      <button class="btn btn-primary" data-action="wk-save-shifts"><i class="fas fa-save"></i> حفظ المواعيد</button>
      <p class="muted-note">يسجّل المدرس حضوره في أي فترة ويُحسب له يوم عمل واحد. التأخير عن بداية الفترة يظهر في تقرير المدرس للعلم فقط بدون خصم.</p>
    </div>

    <div class="card">
      <div class="card-title"><i class="fas fa-user-clock"></i> جداول المدرسين</div>
      <p class="muted-note" style="margin-top:0;">اضغط الأيام لاختيارها ثم «حفظ». الأيام المظللة خارج أيام العمل الطبيعية (السبت إلى الثلاثاء) ويمكن اختيارها أيضاً.</p>
      <div class="wk-cards">${users.map(card).join('')}</div>
      <p class="muted-note">لكل مدرس 3 أيام عادةً واليوم الرابع إجازته الأسبوعية. تغيير الجدول يسري من التاريخ المختار فقط ولا يغيّر حساب ما قبله. المدرس بلا جدول تُحسب له كل أيام عمل الجمعية.</p>
    </div>

    <div class="card">
      <div class="card-title"><i class="fas fa-calendar-days"></i> تقويم الجمعية: عطلات وأيام إضافية</div>
      <div class="wk-cal-form">
        <input type="date" id="wk-date" class="input-field" value="${today}" aria-label="التاريخ">
        <select id="wk-type" class="input-field" aria-label="النوع"><option value="extra">يوم عمل إضافي (اجتماع / حفل...)</option><option value="holiday">عطلة (لا يُحسب غياب)</option></select>
        <input id="wk-title" class="input-field" placeholder="الوصف: اجتماع المدرسين، حفل..." aria-label="الوصف">
        <select id="wk-aud" class="input-field" data-action="wk-aud" aria-label="المطلوبون"><option value="all">كل المدرسين</option><option value="some">مدرسون محددون</option></select>
        <button class="btn btn-success" data-action="wk-add-day"><i class="fas fa-plus"></i> إضافة</button>
      </div>
      <div id="wk-aud-list" class="wk-aud-list hidden">${users.map(u => `<label class="wk-day"><input type="checkbox" value="${esc(u.uid)}"> ${esc(u.name)}</label>`).join('')}</div>
      <div class="table-container"><table><thead><tr><th>التاريخ</th><th>اليوم</th><th>النوع</th><th>الوصف</th><th>المطلوبون</th><th></th></tr></thead><tbody id="wk-cal-body"></tbody></table></div>
      <p class="muted-note">العطلة: لا يُطلب فيها أحد. اليوم الإضافي: يُحسب يوم عمل مطلوباً من المختارين (ومن يغيب عنه يُحسب غائباً)، ومن يحضر يوماً غير مطلوب منه يُحسب له يوماً إضافياً يعوّض غياباً، وما زاد يظهر للإدارة.</p>
    </div>`;
  renderCalTable();
  root.addEventListener('change', (e) => {
    if (e.target.dataset && e.target.dataset.wkDay) chipChanged(e.target);
    if (e.target.id === 'wk-offline') saveOffline(e.target);
  });
  ['wk-ms', 'wk-me', 'wk-es', 'wk-ee'].forEach(id => $(id).addEventListener('input', (e) => { e.target.dataset.dirty = '1'; }));
}

function renderCalTable() {
  const body = $('wk-cal-body');
  if (!body) return;
  const esc = ctx.esc;
  const users = ctx.getUsers() || [];
  const audText = (c) => (!c.audience || c.audience.includes('all') ? 'كل المدرسين' : c.audience.map(id => (users.find(u => u.uid === id) || {}).name || '؟').join('، '));
  const cal = [...calendar].sort((a, b) => (a.date < b.date ? 1 : -1));
  body.innerHTML = cal.map(c => `<tr><td>${esc(ctx.fmtDate(c.date))}</td><td>${C.WEEKDAY_NAMES[C.weekday(c.date)]}</td>
      <td>${c.type === 'holiday' ? '<span class="badge bg-rejected">عطلة</span>' : '<span class="badge bg-approved">يوم إضافي</span>'}</td>
      <td>${esc(c.title || '')}</td><td>${c.type === 'holiday' ? '-' : esc(audText(c))}</td>
      <td><button class="icon-btn mini" data-action="wk-del-day" data-id="${esc(c._id)}" title="حذف" aria-label="حذف"><i class="fas fa-trash" style="color:var(--danger)"></i></button></td></tr>`).join('')
    || '<tr><td colspan="6" class="muted-note" style="padding:14px;">لا توجد أيام في التقويم</td></tr>';
}

/** إعادة رسم تبويب نظام العمل عند تغيّر المستخدمين */
export function refreshWork() { const r = $('work-root'); if (r) r.dataset.ready = ''; renderWork(); }

/** تحديث ملخص بطاقة المدرس فوراً عند اختيار الأيام (قبل الحفظ) */
function chipChanged(el) {
  const uid = el.dataset.wkDay;
  const days = [...document.querySelectorAll(`[data-wk-day="${uid}"]:checked`)].map(x => +x.value);
  const st = $('wk-state-' + uid);
  if (st) { st.textContent = days.length ? `${daysWord(days.length)}: ${C.scheduleText(days)} — لم يُحفظ` : 'بدون أيام — لم يُحفظ'; st.classList.add('unsaved'); st.classList.remove('text-danger'); }
}

const daysWord = (n) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : `${n} أيام`);
