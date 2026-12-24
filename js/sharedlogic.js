/* =========================================================
   النسخ المشتركة للتعديل (دوال خالصة بدون DOM، مغطاة بالاختبارات)
   المدير «يثبّت» نسخة من تقرير أو مستند على الشاشة الرئيسية للمدرسين،
   فيعدّلونها معاً، ثم «ينهي التعديل» فتُحفظ النسخة النهائية في الملفات المحفوظة.
   الحفظ يدمج تعديلات كل شخص مع آخر نسخة على الخادم (دمج ثلاثي) حتى لا
   يمحو أحدٌ تعديلات غيره: كل قسم من التقرير وكل جزء من المستند يُدمج منفرداً.
   ========================================================= */

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * دمج ثلاثي: base النسخة التي بدأ منها المستخدم، local تعديله، remote ما على الخادم الآن.
 * - ما لم يغيّره المستخدم يؤخذ من الخادم، وما غيّره هو فقط يؤخذ منه.
 * - الكائنات تُدمج مفتاحاً مفتاحاً (حتى عمق depth)؛ القوائم والنصوص قيم كاملة.
 * - إن غيّر الطرفان الشيء نفسه يُعتمد تعديل المستخدم (الأحدث) ويُسجل في conflicts.
 */
export function merge3(base, local, remote, depth = 4, path = '') {
  const conflicts = [];
  const value = mergeAt(base, local, remote, depth, path, conflicts);
  return { value, conflicts };
}

function mergeAt(base, local, remote, depth, path, conflicts) {
  if (same(local, base)) return clone(remote);
  if (same(remote, base) || same(remote, local)) return clone(local);
  if (depth > 0 && isObj(local) && isObj(remote)) {
    const b = isObj(base) ? base : {};
    const out = {};
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const v = mergeAt(b[k], local[k], remote[k], depth - 1, path ? `${path}.${k}` : k, conflicts);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  conflicts.push(path || '.');
  return clone(local);
}

function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

/** حجم المحتوى بالبايت تقريباً (حد مستند Firestore 1 ميجابايت) */
export function contentBytes(content) {
  const s = JSON.stringify(content || {});
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c <= 0xdbff) ? (i++, 4) : 3;
  }
  return n;
}
export const MAX_SHARED_BYTES = 950 * 1024;

/* ---------------- التقرير الشامل: أجزاء قابلة للدمج ---------------- */

/** القسم المالي لا يُشارك مع المدرسين؛ يبقى في نسخة الملفات المحفوظة فقط */
export const PRIVATE_PARTS = ['sec-finance'];

/**
 * محتوى التقرير المشترك: { parts: { head, signs, 'sec-…': html }, order: ['sec-…'] }
 * يُقسم إلى الجزء العام (للمدرسين) والجزء الخاص (القسم المالي).
 */
export function splitReport(content) {
  const parts = {}, priv = {};
  Object.entries(content.parts || {}).forEach(([k, v]) => { (PRIVATE_PARTS.includes(k) ? priv : parts)[k] = v; });
  return {
    shared: { parts, order: (content.order || []).filter(k => !PRIVATE_PARTS.includes(k)) },
    privateParts: priv,
    fullOrder: content.order || []
  };
}

/** يعيد الأقسام الخاصة إلى مكانها الأصلي في الترتيب بعد انتهاء التعديل */
export function joinReport(shared, privateParts = {}, fullOrder = []) {
  const parts = Object.assign({}, shared.parts, privateParts);
  const order = [...(shared.order || [])];
  Object.keys(privateParts).forEach(k => {
    if (order.includes(k)) return;
    // يوضع قبل أول قسم كان يليه في الترتيب الأصلي
    const after = fullOrder.slice(fullOrder.indexOf(k) + 1).find(x => order.includes(x));
    if (after) order.splice(order.indexOf(after), 0, k); else order.push(k);
  });
  return { parts, order };
}

/** أسماء من عدّلوا (بدون تكرار) */
export const editorsText = (list = []) => [...new Set(list.filter(Boolean))].join('، ');

/* ---------------- متابعة المدرسين على النسخة المثبتة ---------------- */

const tsOf = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : t && t.seconds ? t.seconds * 1000 : 0);

/**
 * حالة كل مدرس مطلوب منه التعديل: done أنهى تعديلاته، edited عدّل ولم يعلن الإنهاء، none لم يعدّل بعد.
 * teachers: [{uid, name}] من تظهر لهم النسخة (كل المدرسين أو المختارون).
 */
export function sharedProgress(row, teachers = []) {
  const done = (row && row.done) || {}, act = (row && row.activity) || {};
  const list = teachers.map(u => {
    const d = done[u.uid], a = act[u.uid];
    return { uid: u.uid, name: u.name, state: d ? 'done' : a ? 'edited' : 'none', at: d ? d.at : a ? a.at : null };
  });
  const order = { done: 0, edited: 1, none: 2 };
  list.sort((x, y) => order[x.state] - order[y.state] || tsOf(y.at) - tsOf(x.at) || String(x.name).localeCompare(String(y.name), 'ar'));
  const n = (s) => list.filter(x => x.state === s).length;
  return { list, total: list.length, done: n('done'), edited: n('edited'), none: n('none'), allDone: list.length > 0 && n('done') === list.length };
}
