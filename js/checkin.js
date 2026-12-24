/* =========================================================
   تسجيل حضور المدرسين بالموقع (بديل البصمة)
   - زر «سجّل حضوري» في الرئيسية: داخل نطاق مكان العمل يُسجَّل فوراً،
     وخارجه يظهر تنبيه ويُرسل طلب للمدير بالموقع للموافقة.
   - «طلب حضور من خارج المكان» (مأمورية / نشاط خارجي) مع سبب.
   - المدير: تحديد مكان العمل والنطاق، وطلبات الحضور المعلقة (قبول / رفض)، والسجل.
   قواعد الأمان تعيد التحقق من المسافة على الخادم.
   ========================================================= */
import * as DB from './data.js';
import * as C from './checkinlogic.js';

let ctx = null, me = null;
let workplace = null, checkins = [], known = null;
const unsubs = [];
const UI = { from: '', to: '', search: '' };
const $ = (id) => document.getElementById(id);

const isAdmin = () => me && me.role === 'Admin';
const nowTime = () => new Date().toTimeString().slice(0, 5);
const todayRec = () => checkins.find(c => c.uid === me.uid && c.date === ctx.getLocalToday());

export function initCheckin(context) {
  ctx = context;
  ctx.registerActions({
    'ci-checkin': () => checkIn(),
    'ci-request': () => openRequest(null, { reasonOnly: true }),
    'ci-send-request': () => sendRequest(),
    'ci-open': () => ctx.switchView('checkins'),
    'ci-decide': (el) => decide(el.dataset.id, el.dataset.status),
    'ci-wp-here': () => workplaceFromHere(),
    'ci-wp-save': () => saveWorkplaceForm(),
    'ci-filter': () => { UI.from = $('ci-from').value; UI.to = $('ci-to').value; UI.search = $('ci-search').value.trim(); renderView(); }
  });
}

export function startCheckin(user) {
  stopCheckin();
  me = user;
  known = null;
  backfilled = false;
  unsubs.push(DB.watchWorkplace(w => { workplace = w; render(); ctx.onWorkplace && ctx.onWorkplace(); }, (m) => console.warn('workplace', m)));
  unsubs.push(DB.watchCheckins(me, rows => { notifyChanges(rows); checkins = rows; ctx.onCheckins(rows); backfillPresence(rows); render(); }, (m) => console.warn('checkins', m)));
  render();
}

export function stopCheckin() {
  while (unsubs.length) unsubs.pop()();
  checkins = []; workplace = null;
}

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

async function checkIn() {
  const rec = todayRec();
  if (rec && rec.status === 'Approved') return ctx.toast(`حضورك مسجل اليوم الساعة ${rec.time}`, 'success');
  if (!navigator.onLine) return ctx.toast('تسجيل الحضور يحتاج اتصالاً بالإنترنت', 'warning');
  if (!C.validWorkplace(workplace)) {
    return ctx.toast(isAdmin() ? 'حدد مكان العمل أولاً من «حضور المدرسين»' : 'لم يحدد المدير مكان العمل بعد. يمكنك إرسال طلب حضور.', 'warning');
  }
  ctx.showLoader(true, 'جاري تحديد موقعك...');
  let pos;
  try { pos = await getPosition(); }
  catch (e) { ctx.showLoader(false); return openRequest(null, { error: e.message }); }
  ctx.showLoader(false);
  const loc = C.locate(pos, workplace);
  if (!loc.inside) return openRequest(Object.assign({}, pos, loc));
  try {
    await DB.submitCheckin(me, { date: ctx.getLocalToday(), time: nowTime(), lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, distance: loc.distance, inside: true });
    ctx.toast(`تم تسجيل حضورك الساعة ${nowTime()} ✅`, 'success');
  } catch (e) { ctx.toast(e.message, 'error'); }
}

/* ---------------- طلب من خارج المكان ---------------- */

let requestPos = null;
async function openRequest(pos, { error = '', reasonOnly = false } = {}) {
  const rec = todayRec();
  if (rec && rec.status === 'Approved') return ctx.toast('حضورك مسجل اليوم بالفعل', 'success');
  requestPos = pos;
  const msg = $('ci-req-msg');
  if (pos && pos.known) {
    msg.className = 'ci-warn';
    msg.innerHTML = `<i class="fas fa-location-crosshairs"></i> <b>أنت تطلب تسجيل الحضور من خارج مكان العمل</b>
      (تبعد عنه حوالي ${C.distanceText(pos.distance)}).<br>سيتم إرسال طلب للمدير بموقعك الحالي للموافقة عليه.`;
  } else if (error) {
    msg.className = 'ci-warn';
    msg.innerHTML = `<i class="fas fa-triangle-exclamation"></i> ${ctx.esc(error)}<br>يمكنك إرسال طلب حضور للمدير بدون موقع، مع ذكر السبب.`;
  } else {
    msg.className = 'ci-info';
    msg.innerHTML = `<i class="fas fa-circle-info"></i> طلب تسجيل حضور من خارج مكان العمل (مأمورية، نشاط خارجي...). سيُرفق موقعك الحالي إن أمكن، ويُرسل للمدير للموافقة.`;
  }
  $('ci-req-note').value = rec && rec.note ? rec.note : '';
  $('ci-req-note').placeholder = reasonOnly || !pos ? 'السبب (مطلوب): مثلاً مأمورية في ...' : 'السبب (اختياري)';
  $('ci-req-note').dataset.required = reasonOnly || !(pos && pos.known) ? '1' : '';
  ctx.openModal('checkin-modal');
  if (reasonOnly && !pos) {
    try { const p = await getPosition(); requestPos = Object.assign({}, p, C.locate(p, workplace)); }
    catch (e) { /* الطلب يُرسل بدون موقع */ }
  }
}

async function sendRequest() {
  const note = $('ci-req-note').value.trim();
  if ($('ci-req-note').dataset.required && !note) return ctx.toast('اكتب سبب الطلب', 'warning');
  if (!navigator.onLine) return ctx.toast('إرسال الطلب يحتاج اتصالاً بالإنترنت', 'warning');
  const p = requestPos && Number.isFinite(requestPos.lat) ? requestPos : null;
  ctx.showLoader(true);
  try {
    await DB.submitCheckin(me, {
      date: ctx.getLocalToday(), time: nowTime(), note, inside: false,
      lat: p ? +p.lat.toFixed(6) : null, lng: p ? +p.lng.toFixed(6) : null, accuracy: p ? p.accuracy : null, distance: p && p.known ? p.distance : null
    });
    ctx.closeModal('checkin-modal');
    ctx.toast('تم إرسال طلب الحضور للمدير', 'success');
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
  renderCard();
  renderView();
  ctx.onBadge(pendingCheckins());
}

function renderCard() {
  const card = $('checkin-card');
  if (!card) return;
  const rec = todayRec();
  let state;
  if (rec && rec.status === 'Approved') state = `<span class="ci-state ok"><i class="fas fa-circle-check"></i> حضورك مسجل اليوم الساعة ${ctx.esc(rec.time)}${rec.inside ? '' : ' (بموافقة المدير)'}</span>`;
  else if (rec && rec.status === 'Pending') state = `<span class="ci-state wait"><i class="fas fa-hourglass-half"></i> طلب حضورك (${ctx.esc(rec.time)}) بانتظار موافقة المدير</span>`;
  else if (rec && rec.status === 'Rejected') state = `<span class="ci-state no"><i class="fas fa-circle-xmark"></i> رفض المدير طلب حضورك اليوم</span>`;
  else state = `<span class="ci-state">${C.validWorkplace(workplace) ? 'لم تسجّل حضورك اليوم' : 'لم يُحدد مكان العمل بعد'}</span>`;
  const done = rec && rec.status === 'Approved';
  card.innerHTML = `
    <div class="ci-main">
      <div class="ci-icon"><i class="fas fa-fingerprint"></i></div>
      <div><b>حضوري اليوم</b><br>${state}</div>
    </div>
    <div class="ci-actions">
      <button class="btn ${done ? 'btn-outline' : 'btn-success'}" data-action="ci-checkin" ${done ? 'disabled' : ''}><i class="fas fa-location-dot"></i> سجّل حضوري</button>
      ${done ? '' : '<button class="btn btn-outline" data-action="ci-request"><i class="fas fa-paper-plane"></i> طلب حضور من خارج المكان</button>'}
      <button class="icon-btn" data-action="ci-open" title="سجل الحضور" aria-label="سجل الحضور"><i class="fas fa-list"></i></button>
    </div>`;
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
  const row = (r, actions) => `<tr><td style="font-weight:700;">${esc(r.name)}</td><td>${esc(ctx.fmtDate(r.date))}</td><td>${esc(r.time || '')}</td>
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

  root.innerHTML = `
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
