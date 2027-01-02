/* =========================================================
   طبقة البيانات: Firebase Auth + Cloud Firestore
   - Firestore يحتفظ بنسخة كاملة على الجهاز (persistentLocalCache)
     فالقراءة تعمل بدون إنترنت، والكتابة تُحفظ محلياً وتُرسل تلقائياً.
   - كل "أوامر السيرفر" القديمة أصبحت دوال هنا + حسابات في logic.js
   ========================================================= */
import {
  initializeApp, deleteApp,
  initializeAuth, getAuth, indexedDBLocalPersistence, browserLocalPersistence,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider, connectAuthEmulator,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  query, where, onSnapshot, writeBatch, serverTimestamp, connectFirestoreEmulator,
  runTransaction, arrayUnion
} from './vendor/firebase.js';
import { merge3, contentBytes, MAX_SHARED_BYTES } from './sharedlogic.js';
import { firebaseConfig, USERNAME_DOMAIN } from './firebase-config.js';

export const isConfigured = !!firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('PUT-');

let app, auth, db;
let useEmulator = false;
if (isConfigured) {
  app = initializeApp(firebaseConfig);
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

  // للتطوير والاختبار فقط: التشغيل على Firebase Emulator من جهاز المطور (localhost?emulator=1)
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  useEmulator = isLocal && new URLSearchParams(location.search).has('emulator');
  if (useEmulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
}

/* ---------------- تتبع الكتابات المعلقة ---------------- */

let pendingWrites = 0;
const pendingListeners = new Set();
export function onPendingWritesChange(fn) { pendingListeners.add(fn); fn(pendingWrites); return () => pendingListeners.delete(fn); }
function setPending(delta) { pendingWrites += delta; pendingListeners.forEach(fn => fn(pendingWrites)); }

const errorListeners = new Set();
export function onWriteError(fn) { errorListeners.add(fn); }

/**
 * تنفيذ كتابة بدون انتظار الخادم:
 * Firestore يطبقها على النسخة المحلية فوراً، ويُكمل الإرسال عند توفر الإنترنت.
 * ننتظر لحظة قصيرة فقط لنعرف هل وصلت للخادم أم حُفظت محلياً.
 * @returns {Promise<'synced'|'local'>}
 */
async function write(promiseFactory, label, waitMs = 1500) {
  setPending(1);
  let settled = false; // هل أخبرنا المستخدم بالنتيجة بالفعل؟
  const p = Promise.resolve().then(promiseFactory);
  p.then(() => setPending(-1), (err) => {
    setPending(-1);
    console.error(label, err);
    // إذا رُفضت الكتابة بعد أن قلنا "تم الحفظ محلياً" نُبلغ المستخدم
    if (settled) errorListeners.forEach(fn => fn(translateError(err), label));
  });
  try {
    return await Promise.race([p.then(() => 'synced'), new Promise(r => setTimeout(() => r('local'), waitMs))]);
  } catch (err) {
    throw new Error(translateError(err));
  } finally {
    settled = true;
  }
}

export function translateError(err) {
  const code = (err && err.code) || '';
  const map = {
    'permission-denied': 'ليس لديك صلاحية لهذه العملية',
    'auth/invalid-credential': 'اسم المستخدم أو كلمة المرور غير صحيحة',
    'auth/wrong-password': 'اسم المستخدم أو كلمة المرور غير صحيحة',
    'auth/user-not-found': 'اسم المستخدم أو كلمة المرور غير صحيحة',
    'auth/invalid-email': 'اسم المستخدم غير صالح (حروف إنجليزية وأرقام فقط)',
    'auth/too-many-requests': 'محاولات كثيرة، حاول بعد قليل',
    'auth/network-request-failed': 'لا يوجد اتصال بالإنترنت (تسجيل الدخول لأول مرة يحتاج إنترنت)',
    'auth/email-already-in-use': 'اسم المستخدم مستخدم بالفعل',
    'auth/weak-password': 'كلمة المرور ضعيفة (6 أحرف على الأقل)',
    'auth/requires-recent-login': 'يرجى تسجيل الخروج والدخول مرة أخرى ثم المحاولة',
    'unavailable': 'لا يوجد اتصال بالإنترنت'
  };
  return map[code] || (err && err.message) || 'حدث خطأ غير متوقع';
}

/* ---------------- المستخدمون والدخول ---------------- */

export function usernameToEmail(username) {
  const u = String(username).trim().toLowerCase();
  return u.includes('@') ? u : `${u}@${USERNAME_DOMAIN}`;
}

/** بريد حساب الدخول الحالي: البريد الافتراضي، أو حساب دخول جديد عيّن له المدير كلمة مرور */
async function loginEmail(username) {
  const email = usernameToEmail(username);
  if (String(username).includes('@')) return email;
  try {
    const snap = await getDoc(doc(db, 'logins', String(username).trim().toLowerCase()));
    if (snap.exists() && snap.data().email) return snap.data().email;
  } catch (e) { /* بدون اتصال: البريد الافتراضي */ }
  return email;
}

export async function login(username, password) {
  await signInWithEmailAndPassword(auth, await loginEmail(username), password);
}

export function logout() { return signOut(auth); }
export function isSignedIn() { return !!(auth && auth.currentUser); }

/** يستدعي fn بالملف الشخصي للمستخدم أو null. يعمل بدون إنترنت من النسخة المحفوظة. */
export function watchSession(fn) {
  let unsubProfile = null;
  return onAuthStateChanged(auth, (user) => {
    if (unsubProfile) { unsubProfile(); unsubProfile = null; }
    if (!user) return fn(null);
    let unsubPrimary = null;
    const stopPrimary = () => { if (unsubPrimary) { unsubPrimary(); unsubPrimary = null; } };
    const onErr = (err) => fn({ uid: user.uid, missingProfile: true, error: translateError(err) });
    const unsubLogin = onSnapshot(doc(db, 'users', user.uid), { includeMetadataChanges: true }, (snap) => {
      if (!snap.exists()) { stopPrimary(); return fn({ uid: user.uid, missingProfile: true, fromCache: snap.metadata.fromCache }); }
      // ملف لم يصل للخادم بعد (مثل لحظة إنشاء أول مدير): ننتظر تأكيده قبل بدء الاشتراكات
      if (snap.metadata.hasPendingWrites) return;
      const data = snap.data();
      if (!data.aliasOf) { stopPrimary(); return fn(profileOf(user.uid, user.uid, data)); }
      // حساب دخول بكلمة مرور عيّنها المدير: الهوية والصلاحيات من الحساب الأصلي
      if (unsubPrimary && unsubPrimary.id === data.aliasOf) return;
      stopPrimary();
      unsubPrimary = onSnapshot(doc(db, 'users', data.aliasOf), (p) => {
        if (!p.exists()) return fn({ uid: user.uid, missingProfile: true, fromCache: p.metadata.fromCache });
        fn(profileOf(data.aliasOf, user.uid, p.data()));
      }, onErr);
      unsubPrimary.id = data.aliasOf;
    }, onErr);
    unsubProfile = () => { unsubLogin(); stopPrimary(); };
  });
}

/** الملف الشخصي: uid هو هوية المستخدم في كل السجلات، وحساب دخول قديم بعد تعيين كلمة مرور جديدة يُعامل كموقوف */
function profileOf(uid, authUid, data) {
  const p = Object.assign({ uid }, data);
  if ((data.loginUid || uid) !== authUid) { p.active = false; p.loginReplaced = true; }
  return p;
}

export async function isSetupDone() {
  const snap = await getDoc(doc(db, 'meta', 'setup'));
  return snap.exists();
}

/** إنشاء أول مدير للمنظومة (مرة واحدة فقط، تمنعها قواعد الأمان بعد ذلك) */
export async function setupFirstAdmin({ username, name, password }) {
  const cred = await createUserWithEmailAndPassword(auth, usernameToEmail(username), password);
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', cred.user.uid), {
    username: username.toLowerCase(), name, role: 'Admin', canViewReport: true,
    annualBalance: 21, active: true, createdAt: serverTimestamp()
  });
  batch.set(doc(db, 'meta', 'setup'), { by: cred.user.uid, at: serverTimestamp() });
  await batch.commit();
}

/**
 * إنشاء حساب مستخدم جديد بواسطة المدير.
 * نستخدم نسخة ثانية من Firebase حتى لا يُسجَّل خروج المدير.
 */
export async function createUserAccount({ username, name, password, role, annualBalance, canViewReport, canManageFinance }) {
  const secondary = initializeApp(firebaseConfig, 'secondary-' + Date.now());
  try {
    const secAuth = getAuth(secondary);
    if (useEmulator) connectAuthEmulator(secAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const cred = await createUserWithEmailAndPassword(secAuth, usernameToEmail(username), password);
    await signOut(secAuth);
    await setDoc(doc(db, 'users', cred.user.uid), {
      username: username.toLowerCase(), name, role, annualBalance: +annualBalance || 0,
      canViewReport: !!canViewReport, canManageFinance: !!canManageFinance, active: true, createdAt: serverTimestamp()
    });
    return cred.user.uid;
  } finally {
    deleteApp(secondary).catch(() => {});
  }
}

/**
 * المدير يعيّن كلمة مرور جديدة لمستخدم (بدون Cloud Functions):
 * يُنشأ حساب دخول جديد بنفس اسم المستخدم يشير للحساب الأصلي، فيبقى المستخدم بنفس سجلاته،
 * ويتوقف حساب الدخول القديم (وكلمة مروره) فوراً بقواعد الأمان.
 */
export async function setUserPassword(me, user, password) {
  if (!navigator.onLine) throw new Error('تعيين كلمة المرور يحتاج اتصالاً بالإنترنت');
  const username = String(user.username || '').trim().toLowerCase();
  if (!username) throw new Error('لا يوجد اسم مستخدم لهذا الحساب');
  let seq = Number(user.loginSeq) || 0, email, newUid;
  const secondary = initializeApp(firebaseConfig, 'secondary-' + Date.now());
  try {
    const secAuth = getAuth(secondary);
    if (useEmulator) connectAuthEmulator(secAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    // محاولة سابقة لم تكتمل قد تكون حجزت البريد التالي: نتخطاه
    for (let tries = 0; !newUid; tries++) {
      seq++;
      email = `${username}.login${seq}@${USERNAME_DOMAIN}`;
      try { newUid = (await createUserWithEmailAndPassword(secAuth, email, password)).user.uid; }
      catch (e) { if (e.code !== 'auth/email-already-in-use' || tries >= 5) throw e; }
    }
    await signOut(secAuth);
  } finally {
    deleteApp(secondary).catch(() => {});
  }
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', newUid), { aliasOf: user.uid, username, createdBy: me.uid, createdAt: serverTimestamp() });
  batch.update(doc(db, 'users', user.uid), {
    loginUid: newUid, loginSeq: seq, passwordSetAt: serverTimestamp(), passwordSetBy: me.name || '', updatedAt: serverTimestamp()
  });
  batch.set(doc(db, 'logins', username), { email, updatedAt: serverTimestamp() });
  // حساب الدخول السابق (إن وُجد من تعيين سابق) لم يعد له حاجة
  if (user.loginUid && user.loginUid !== user.uid) batch.delete(doc(db, 'users', user.loginUid));
  await batch.commit();
}

export function updateUserProfile(uid, data) {
  return write(() => updateDoc(doc(db, 'users', uid), Object.assign({}, data, { updatedAt: serverTimestamp() })), 'updateUser');
}

export async function changeMyPassword(oldPassword, newPassword) {
  const user = auth.currentUser;
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, oldPassword));
  await updatePassword(user, newPassword);
}

/* ---------------- الاشتراك في البيانات (لحظي + بدون إنترنت) ---------------- */

/** اشتراك لحظي مع إعادة المحاولة إذا رُفض (مثلاً قبل وصول صلاحيات المستخدم للخادم) */
function watch(q, fn, onError, markPending = false) {
  let unsub = null, timer = null, stopped = false, tries = 0;
  const start = () => {
    unsub = onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      tries = 0;
      // markPending: سجل محفوظ على الجهاز لم يُرفع بعد (_pending)
      fn(snap.docs.map(d => Object.assign({ _id: d.id }, d.data(), markPending && d.metadata.hasPendingWrites ? { _pending: true } : null)), { fromCache: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites });
    }, (err) => {
      if (stopped) return;
      tries++;
      if (tries <= 4) timer = setTimeout(start, 1000 * tries);
      else { console.error(err); onError && onError(translateError(err)); }
    });
  };
  start();
  return () => { stopped = true; clearTimeout(timer); if (unsub) unsub(); };
}

// ملفات حسابات الدخول البديلة (aliasOf) ليست مستخدمين مستقلين
export const watchUsers = (fn, e) => watch(collection(db, 'users'), rows => fn(rows.filter(r => !r.aliasOf).map(r => Object.assign({ uid: r._id }, r))), e);
export const watchStudents = (fn, e) => watch(collection(db, 'students'), fn, e);
export const watchActivities = (fn, e) => watch(collection(db, 'activities'), fn, e);

export function watchLeaves(me, fn, e) {
  const q = me.role === 'Admin'
    ? collection(db, 'leaves')
    : query(collection(db, 'leaves'), where('teacherUid', '==', me.uid));
  return watch(q, rows => fn(rows.map(r => Object.assign({ id: r._id }, r))), e);
}

/* ---------------- الحضور بالموقع (بديل البصمة) ---------------- */

/** مكان العمل: { lat, lng, radius, cosLat, name } أو null */
export function watchWorkplace(fn, e) {
  let unsub = null, timer = null, stopped = false, tries = 0;
  const start = () => {
    unsub = onSnapshot(doc(db, 'meta', 'workplace'), (snap) => { tries = 0; fn(snap.exists() ? snap.data() : null); }, (err) => {
      if (stopped) return;
      if (++tries <= 4) timer = setTimeout(start, 1000 * tries);
      else { console.error(err); e && e(translateError(err)); }
    });
  };
  start();
  return () => { stopped = true; clearTimeout(timer); if (unsub) unsub(); };
}

export function saveWorkplace(me, w) {
  // merge: حفظ المكان لا يمسح مواعيد الفترات والعكس
  return write(() => setDoc(doc(db, 'meta', 'workplace'), Object.assign({}, w, { updatedBy: me.uid, updatedByName: me.name || '', updatedAt: serverTimestamp() }), { merge: true }), 'saveWorkplace', 8000);
}

/* مظهر الرئيسية: خلفية لوحة البصمة { homeBg: newyear | purple | custom, homeBgData, festive } */
export function watchAppearance(fn, e) {
  return onSnapshot(doc(db, 'meta', 'appearance'), (snap) => fn(snap.exists() ? snap.data() : null), (err) => e && e(translateError(err)));
}
export function saveAppearance(me, a) {
  return write(() => setDoc(doc(db, 'meta', 'appearance'), Object.assign({}, a, { updatedBy: me.uid, updatedByName: me.name || '', updatedAt: serverTimestamp() }), { merge: true }), 'saveAppearance', 12000);
}

/* تقويم الجمعية: عطلات وأيام عمل إضافية (اجتماع، حفل...) بمن المطلوب فيها */
export const watchCalendar = (fn, e) => watch(collection(db, 'calendar'), fn, e);
export function saveCalendarDay(me, c) {
  return write(() => addDoc(collection(db, 'calendar'), Object.assign({}, c, { createdBy: me.uid, createdByName: me.name || '', createdAt: serverTimestamp() })), 'saveCalendarDay', 8000);
}
export const deleteCalendarDay = (id) => write(() => deleteDoc(doc(db, 'calendar', id)), 'deleteCalendarDay', 8000);

/** المدير يرى كل السجلات، والمدرس سجلاته فقط */
export function watchCheckins(me, fn, e) {
  const q = me.role === 'Admin' ? collection(db, 'checkins') : query(collection(db, 'checkins'), where('uid', '==', me.uid));
  return watch(q, fn, e, true);
}

/** تسجيل حضور اليوم أو طلبه: سجل واحد لكل مستخدم في اليوم (uid_date) */
export function submitCheckin(me, rec, waitMs = 10000) {
  const id = `${me.uid}_${rec.date}`;
  const data = {
    uid: me.uid, name: me.name || '', date: rec.date, time: rec.time,
    lat: rec.lat ?? null, lng: rec.lng ?? null, accuracy: rec.accuracy ?? null, distance: rec.distance ?? null,
    inside: !!rec.inside, status: rec.inside ? 'Approved' : 'Pending', note: rec.note || '',
    // وقت الجهاز لحظة الضغط: لو رُفع السجل متأخراً (بدون إنترنت) يظهر الفرق للمدير
    deviceAt: Date.now(),
    createdAt: serverTimestamp()
  };
  return write(() => {
    const b = writeBatch(db);
    b.set(doc(db, 'checkins', id), data);
    // «حاضر اليوم» بدون الموقع: يقرؤه الجميع لاختيار المدرسين المنفذين في كشف الحضور
    if (data.status === 'Approved') b.set(doc(db, 'presence', id), presenceData(data));
    return b.commit();
  }, 'submitCheckin', waitMs);
}

const presenceData = (r) => ({ uid: r.uid, name: r.name || '', date: r.date, createdAt: serverTimestamp() });

/** قرار المدير على طلب حضور: القبول يجعل المدرس «حاضراً» في ذلك اليوم، والرفض يلغيه */
export function decideCheckin(me, rec, status) {
  return write(() => {
    const b = writeBatch(db);
    b.update(doc(db, 'checkins', rec._id), { status, decidedBy: me.uid, decidedByName: me.name || '', decidedAt: serverTimestamp() });
    if (status === 'Approved') b.set(doc(db, 'presence', rec._id), presenceData(rec));
    else b.delete(doc(db, 'presence', rec._id));
    return b.commit();
  }, 'decideCheckin', 8000);
}

/** المدير: إنشاء «حاضر» لسجلات معتمدة سابقة إن لم يوجد */
export function ensurePresence(rows) {
  return write(() => {
    const b = writeBatch(db);
    rows.forEach(r => b.set(doc(db, 'presence', r._id), presenceData(r)));
    return b.commit();
  }, 'ensurePresence', 8000);
}

/** المدرسون الحاضرون (حضور معتمد بالموقع) في يوم */
export const watchPresence = (date, fn, e) => watch(query(collection(db, 'presence'), where('date', '==', date)), fn, e);

function rangeQuery(name, start, end) {
  const c = collection(db, name);
  const conds = [];
  if (start) conds.push(where('date', '>=', start));
  if (end) conds.push(where('date', '<=', end));
  return conds.length ? query(c, ...conds) : c;
}
export const watchAttendance = (start, end, fn, e) => watch(rangeQuery('attendance', start, end), fn, e);
export const watchPerformance = (start, end, fn, e) => watch(rangeQuery('performance', start, end), fn, e);

/**
 * قراءة سجلات الحضور لفترة مرة واحدة (للمقارنة بالفترة السابقة في التقرير الشامل).
 * ننتظر نسخة الخادم حتى لا نقارن ببيانات ناقصة من الذاكرة المحلية،
 * وبدون إنترنت (أو إذا تأخر الخادم) نكتفي بآخر نسخة محلية.
 */
export function fetchAttendance(start, end, opts) { return fetchRange('attendance', start, end, opts); }
/** سجلات الأداء اليومي لفترة مرة واحدة (لمتابعة ما نُفّذ من المنهج وتعبئة تقارير البرامج) */
export function fetchPerformance(start, end, opts) { return fetchRange('performance', start, end, opts); }

function fetchRange(name, start, end, { timeout = 6000 } = {}) {
  return new Promise((resolve) => {
    let last = null, lastFromCache = true, done = false, unsub = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (unsub) { unsub(); unsub = null; }
      resolve({ rows: last || [], fromCache: lastFromCache });
    };
    const timer = setTimeout(finish, navigator.onLine === false ? 800 : timeout);
    try {
      unsub = onSnapshot(rangeQuery(name, start, end), { includeMetadataChanges: true }, (snap) => {
        last = snap.docs.map(d => Object.assign({ _id: d.id }, d.data()));
        lastFromCache = snap.metadata.fromCache;
        if (!lastFromCache) finish();
      }, finish);
      if (done && unsub) { unsub(); unsub = null; }
    } catch (e) { finish(); }
  });
}

/* ---------------- الأوامر (كانت في السيرفر) ---------------- */

export function submitAttendance(me, { date, studentIds, programs, teachers, unverifiedUids = [] }) {
  return write(() => addDoc(collection(db, 'attendance'), Object.assign({
    date, studentIds, programs,
    teacherNames: teachers.map(t => t.name),
    teacherUids: teachers.map(t => t.uid).filter(Boolean),
    createdBy: me.uid, createdByName: me.name, createdAt: serverTimestamp()
  }, unverifiedUids.length ? { unverifiedUids } : null)), 'submitAttendance');
}

export function deleteAttendance(id) {
  return write(() => deleteDoc(doc(db, 'attendance', id)), 'deleteAttendance');
}

/** حقول اختيار الأداء المسموح حفظها (بدون قيم undefined التي يرفضها Firestore) */
function choiceData(c) {
  const out = {
    program: String(c.program || '').trim(),
    kind: c.kind || 'activity',
    level: String(c.level || '').trim(),
    keyword: String(c.keyword || '').trim()
  };
  if (typeof c.order === 'number' && Number.isFinite(c.order)) out.order = c.order;
  if (c.hidden) out.hidden = true;
  if (c.source) out.source = String(c.source);
  return out;
}

/**
 * تسجيل الأداء اليومي: الأنشطة المختارة وتفاصيل الجلسة، مع إضافة الأنشطة الجديدة
 * التي كتبها المدرس إلى قائمة اختيارات البرنامج في نفس العملية.
 */
export function submitPerformance(me, rec) {
  const { date, program, items, notes, newActivity } = rec;
  const adds = rec.newActivities || (newActivity ? [newActivity] : []);
  const list = (v) => (Array.isArray(v) ? v.map(x => String(x || '').trim()).filter(Boolean) : []);
  return write(async () => {
    const batch = writeBatch(db);
    adds.forEach(a => batch.set(doc(collection(db, 'activities')), Object.assign(choiceData(Object.assign({ kind: 'activity', program }, a)), { createdBy: me.uid, createdAt: serverTimestamp() })));
    const data = {
      date, program, items, notes: notes || '',
      teacher: me.name, teacherUid: me.uid, createdBy: me.uid, createdAt: serverTimestamp()
    };
    if (rec.session) data.session = String(rec.session);
    if (Number(rec.kids) > 0) data.kids = Math.round(Number(rec.kids));
    ['methods', 'outcomes', 'issues'].forEach(k => { const v = list(rec[k]); if (v.length) data[k] = v; });
    const stories = (rec.stories || []).filter(x => x && (x.name || x.studentId)).map(x => ({
      studentId: String(x.studentId || ''), name: String(x.name || ''), progress: String(x.progress || ''), text: String(x.text || '')
    }));
    if (stories.length) data.stories = stories;
    if (rec.achievements && String(rec.achievements).trim()) data.achievements = String(rec.achievements).trim();
    batch.set(doc(collection(db, 'performance')), data);
    await batch.commit();
  }, 'submitPerformance');
}

export function requestLeave(me, { date, type }) {
  return write(() => addDoc(collection(db, 'leaves'), {
    teacherUid: me.uid, teacher: me.name, date, type, status: 'Pending',
    createdBy: me.uid, createdAt: serverTimestamp()
  }), 'requestLeave');
}

export function addManualLeave(me, { teacher, date, type }) {
  return write(() => addDoc(collection(db, 'leaves'), {
    teacherUid: teacher.uid || '', teacher: teacher.name, date, type, status: 'Approved',
    createdBy: me.uid, decidedBy: me.name, createdAt: serverTimestamp(), decidedAt: serverTimestamp()
  }), 'addManualLeave');
}

export function setLeaveStatus(me, id, status) {
  return write(() => updateDoc(doc(db, 'leaves', id), { status, decidedBy: me.name, decidedAt: serverTimestamp() }), 'manageLeave');
}

export function updateStudentLevel(me, id, level) {
  return write(() => updateDoc(doc(db, 'students', String(id)), { newLevel: level, updatedBy: me.uid, updatedAt: serverTimestamp() }), 'updateStudentLevel');
}

export function saveStudent(me, student) {
  const data = Object.assign({}, student, { id: String(student.id), updatedBy: me.uid, updatedAt: serverTimestamp() });
  delete data._id;
  return write(() => setDoc(doc(db, 'students', data.id), data, { merge: true }), 'saveStudent');
}

export function deleteStudent(id) {
  return write(() => deleteDoc(doc(db, 'students', String(id))), 'deleteStudent');
}

/** كتابة مجموعة كبيرة على دفعات (حد Firestore 500 عملية للدفعة) */
async function batchedSet(entries) {
  for (const part of chunkWrites(entries, ([, data]) => data)) {
    const batch = writeBatch(db);
    part.forEach(([ref, data]) => batch.set(ref, data, { merge: true }));
    await batch.commit();
  }
}

export function importStudents(me, students) {
  return write(() => batchedSet(students.map(s => [doc(db, 'students', String(s.id)), Object.assign({}, s, { id: String(s.id), active: true, updatedBy: me.uid, updatedAt: serverTimestamp() })])), 'importStudents');
}

export function deleteActivity(id) {
  return write(() => deleteDoc(doc(db, 'activities', id)), 'deleteActivity');
}

/**
 * حفظ اختيارات الأداء دفعة واحدة: إضافة (من مكتبة التقارير أو يدوياً) وتحديث (ترتيب، اسم، مجموعة، إخفاء) وحذف.
 * الدفعات تُرسل معاً بدون انتظار متتابع حتى تُطبق كلها على الجهاز فوراً حتى بدون إنترنت.
 */
export function saveChoices(me, { add = [], update = [], remove = [] } = {}) {
  return write(async () => {
    const ops = [
      ...add.map(c => (b) => b.set(doc(collection(db, 'activities')), Object.assign(choiceData(c), { createdBy: me.uid, createdAt: serverTimestamp() }))),
      ...update.map(u => (b) => b.update(doc(db, 'activities', u.id), Object.assign({}, u.data, { updatedAt: serverTimestamp() }))),
      ...remove.map(id => (b) => b.delete(doc(db, 'activities', id)))
    ];
    const commits = [];
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(db);
      ops.slice(i, i + 400).forEach(f => f(b));
      commits.push(b.commit());
    }
    await Promise.all(commits);
  }, 'saveChoices', (add.length + update.length + remove.length > 40 && navigator.onLine !== false) ? 15000 : 1500);
}

/* ---------------- الشؤون الإدارية والمالية ---------------- */

/** المجموعات المسموح الكتابة فيها من شاشة الشؤون الإدارية (والصلاحيات تفرضها firestore.rules) */
const OFFICE_COLLECTIONS = new Set(['employees', 'requests', 'claims', 'adjustments', 'advances', 'payrolls', 'payslips', 'transactions', 'correspondence', 'documents', 'meta',
  'accounts', 'items', 'parties', 'projects', 'receipts', 'cheques', 'settlements', 'budgets', 'tripSheets', 'brooke', 'assets', 'attachments', 'periods', 'auditLog']);

/** مجموعات يُسمح بالاشتراك فيها للقراءة فقط من الشؤون الإدارية */
const OFFICE_READ_ONLY = new Set(['leaves']);

/** معرف جديد قبل الحفظ (لربط سجلين ببعض في نفس العملية) */
export function newId(col) { return ref(col, null).id; }

function ref(col, id) {
  if (!OFFICE_COLLECTIONS.has(col)) throw new Error('مجموعة غير مسموحة: ' + col);
  return id ? doc(db, col, String(id)) : doc(collection(db, col));
}

/** اشتراك لحظي في مجموعة كاملة، أو في سجلات مستخدم معين فقط (field == value) */
export function watchOffice(col, fn, onError, field, value) {
  if (!OFFICE_COLLECTIONS.has(col) && !OFFICE_READ_ONLY.has(col)) throw new Error('مجموعة غير مسموحة: ' + col);
  const q = field ? query(collection(db, col), where(field, '==', value)) : collection(db, col);
  return watch(q, fn, onError);
}

/** قوائم الاختيار (بنود المطالبات، طرق الدفع...): يقرؤها كل الأعضاء لأنها تظهر في نماذجهم */
export const watchFinanceLists = (fn, onError) => watchMeta('financeLists', fn, onError);
export const watchFinanceSettings = (fn, onError) => watchMeta('finance', fn, onError);

function watchMeta(id, fn, onError) {
  let unsub = null;
  try {
    unsub = onSnapshot(doc(db, 'meta', id), snap => fn(snap.exists() ? snap.data() : {}), err => onError && onError(translateError(err)));
  } catch (e) { onError && onError(translateError(e)); }
  return () => unsub && unsub();
}

/** سجلات مرتبطة بسجل آخر أو بفترة، تُقرأ عند الحاجة فقط (المرفقات، سجل التعديلات) */
export async function fetchOffice(col, ...conds) {
  if (!OFFICE_COLLECTIONS.has(col)) throw new Error('مجموعة غير مسموحة: ' + col);
  const snap = await getDocs(query(collection(db, col), ...conds.map(([f, op, v]) => where(f, op, v))));
  return snap.docs.map(d => Object.assign({ _id: d.id }, d.data()));
}

/**
 * تقسيم الكتابات إلى دفعات. قواعد الأمان تقرأ حالة إقفال كل شهر تمسه الدفعة،
 * وFirestore يسمح بعدد محدود من هذه القراءات في الدفعة الواحدة.
 */
const MAX_MONTHS = 5;
function chunkWrites(list, dataOf) {
  const out = [];
  let cur = [], months = new Set(), bytes = 0;
  for (const w of list) {
    const d = dataOf(w) || {};
    const mine = [d.period, typeof d.date === 'string' ? d.date.slice(0, 7) : ''].filter(Boolean);
    const next = new Set([...months, ...mine]);
    if (cur.length && (cur.length >= 450 || next.size > MAX_MONTHS || bytes > 4e6)) { out.push(cur); cur = []; months = new Set(mine); bytes = 0; } else months = next;
    bytes += typeof d.data === 'string' ? d.data.length : 0;
    cur.push(w);
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * تنفيذ عدة عمليات معاً (كلها تنجح أو كلها تفشل) — تعمل بدون إنترنت.
 * ops: [{ op: 'add'|'set'|'update'|'delete', col, id?, data?, months? }]
 * months: الشهور التي يمسها تعديل لا يحمل تاريخاً (لتقسيم الدفعات الكبيرة)
 * يرجع { result: 'synced'|'local', ids: [...] } — ids هي معرفات السجلات المضافة بالترتيب.
 */
export async function officeBatch(me, ops, label = 'officeBatch') {
  const ids = [];
  const prepared = ops.map(o => {
    const r = ref(o.col, o.id || null);
    if (o.op === 'add') ids.push(r.id);
    const data = o.data ? Object.assign({}, o.data) : null;
    if (data) {
      delete data._id;
      data.updatedAt = serverTimestamp();
      data.updatedBy = me.uid;
      if (o.op === 'add') { data.createdAt = serverTimestamp(); data.createdBy = me.uid; data.createdByName = me.name; }
    }
    return { op: o.op, ref: r, data, merge: o.merge, months: o.months };
  });
  const result = await write(async () => {
    // الدفعات تُرسل معاً بلا انتظار متتابع حتى تُطبق كلها على الجهاز فوراً حتى بدون إنترنت
    await Promise.all(chunkWrites(prepared, p => p.months || p.data).map(part => {
      const batch = writeBatch(db);
      part.forEach(p => {
        if (p.op === 'delete') batch.delete(p.ref);
        else if (p.op === 'update') batch.update(p.ref, p.data);
        else batch.set(p.ref, p.data, p.merge ? { merge: true } : {});
      });
      return batch.commit();
    }));
  }, label);
  return { result, ids };
}

/* ---------------- النسخ الاحتياطي ---------------- */

const BACKUP_COLLECTIONS = ['users', 'students', 'activities', 'attendance', 'performance', 'leaves',
  'employees', 'requests', 'claims', 'adjustments', 'advances', 'payrolls', 'payslips', 'transactions', 'correspondence', 'documents',
  'accounts', 'items', 'parties', 'projects', 'receipts', 'cheques', 'settlements', 'budgets', 'tripSheets', 'brooke', 'assets', 'financeMeta'];
/** مجموعات تُحفظ في النسخة ولا تُسترجع آلياً: سجل التعديلات لا يُكتب إلا لحظة التعديل، والإقفال قرار المدير */
const BACKUP_READ_ONLY = ['auditLog', 'periods'];
const FINANCE_META = ['finance', 'financeLists'];

export async function exportBackup({ attachments = false } = {}) {
  const out = { app: 'masrbokra', version: 1, exportedAt: new Date().toISOString(), collections: {} };
  for (const name of [...BACKUP_COLLECTIONS, ...BACKUP_READ_ONLY, ...(attachments ? ['attachments'] : [])]) {
    if (name === 'financeMeta') {
      const docs = await Promise.all(FINANCE_META.map(id => getDoc(doc(db, 'meta', id))));
      out.collections[name] = docs.filter(d => d.exists()).map(d => { const { updatedAt, ...data } = d.data(); return Object.assign({ _id: d.id }, data); });
      continue;
    }
    const snap = await getDocs(collection(db, name));
    out.collections[name] = snap.docs.map(d => {
      const data = d.data();
      for (const k of Object.keys(data)) if (data[k] && typeof data[k].toDate === 'function') data[k] = data[k].toDate().toISOString();
      return Object.assign({ _id: d.id }, data);
    });
  }
  return out;
}

/** استرجاع نسخة احتياطية (أو بيانات منقولة من Google Sheets بنفس الصيغة) */
export async function importBackup(backup) {
  if (!backup || !backup.collections) throw new Error('ملف غير صالح');
  const entries = [];
  for (const name of [...BACKUP_COLLECTIONS, 'attachments']) {
    if (name === 'users') continue; // الحسابات تُنشأ من شاشة المستخدمين فقط
    for (const row of backup.collections[name] || []) {
      const data = Object.assign({}, row);
      const id = data._id || (name === 'students' ? String(data.id) : null);
      delete data._id;
      entries.push([id ? doc(db, name === 'financeMeta' ? 'meta' : name, String(id)) : doc(collection(db, name)), data]);
    }
  }
  await batchedSet(entries);
  return entries.length;
}

const REPORT_COLLECTIONS = new Set(['students', 'attendance', 'performance', 'activities', 'leaves']);
/**
 * حفظ تعديلات ملف بيانات التقرير (js/reportdata.js). كل سجل ومعه سطر في سجل التعديلات في نفس الدفعة.
 * الدفعات متتابعة: لو انقطع الاتصال يُعاد استيراد نفس الملف فيُكمل الباقي فقط.
 */
export async function applyReportData(me, ops, onProgress = () => {}) {
  if (navigator.onLine === false) throw new Error('الاستيراد يحتاج اتصالاً بالإنترنت');
  const pick = (src, keys) => Object.fromEntries(keys.filter(k => src && src[k] !== undefined).map(k => [k, src[k]]));
  for (let i = 0; i < ops.length; i += 200) {
    const b = writeBatch(db);
    for (const o of ops.slice(i, i + 200)) {
      if (!REPORT_COLLECTIONS.has(o.col)) throw new Error('مجموعة غير مسموحة: ' + o.col);
      const r = o.id ? doc(db, o.col, String(o.id)) : doc(collection(db, o.col)), stamp = { updatedBy: me.uid, updatedAt: serverTimestamp() };
      if (o.op === 'delete') b.delete(r);
      else if (o.op === 'update') b.update(r, Object.assign({}, o.data, stamp));
      else b.set(r, Object.assign({}, o.data, o.col === 'students' ? { id: String(o.id) } : {}, { source: 'excel', createdBy: me.uid, createdByName: me.name || '', createdAt: serverTimestamp() }));
      const keys = Object.keys(o.data || {});
      b.set(doc(collection(db, 'auditLog')), {
        col: o.col, docId: r.id, action: o.op, label: `${o.label || ''} (من Excel)`,
        before: o.op === 'update' ? pick(o.before, keys) : o.op === 'delete' ? pick(o.before, Object.keys(o.before).filter(k => !k.startsWith('_') && !/At$/.test(k))) : null,
        after: o.op === 'delete' ? null : o.data, createdBy: me.uid, createdByName: me.name || '', createdAt: serverTimestamp()
      });
    }
    await b.commit();
    onProgress(Math.min(ops.length, i + 200));
  }
}

/* ---------------- المستندات على Google Drive ---------------- */

/** رمز هوية المستخدم الحالي، يتحقق منه سكربت Google */
export const idToken = () => auth.currentUser.getIdToken();
/** جهاز واحد يرفع كل مستند: الحجز ينتهي بعد 5 دقائق لو انقطع الجهاز */
export function claimAttachment(me, id) {
  const r = doc(db, 'attachments', id);
  return runTransaction(db, async (tx) => {
    const s = await tx.get(r), d = s.exists() && s.data();
    if (!d || d.cloud !== 'wait' || (d.claim && Date.now() - d.claim.at < 3e5)) return null;
    tx.update(r, { claim: { uid: me.uid, at: Date.now() } });
    return Object.assign({ _id: id }, d);
  });
}
export const releaseAttachment = (id) => updateDoc(doc(db, 'attachments', id), { claim: null });
/** الرابط يُكتب على المستند وعلى سجله معاً، ثم تُمسح الأجزاء من قاعدة البيانات */
export async function finishAttachment(me, a, { driveId, url }, partIds) {
  await runTransaction(db, async (tx) => {
    const o = doc(db, a.ownerCol, a.ownerId), s = await tx.get(o);
    // مستند مطالبة صُرفت: يظهر أيضاً على حركة صرفها
    const paid = a.ownerCol === 'claims' && s.exists() && s.data().transactionId ? doc(db, 'transactions', s.data().transactionId) : null, p = paid && await tx.get(paid);
    if (p && p.exists()) tx.update(paid, { docs: (p.data().docs || []).map(d => d.id === a._id ? Object.assign({}, d, { url, driveId }) : d), updatedAt: serverTimestamp(), updatedBy: me.uid });
    if (s.exists()) {
      const docs = [...(s.data().docs || [])], i = docs.findIndex(d => d.id === a._id), entry = { id: a._id, name: a.name || 'مستند', mime: a.mime, pages: a.pages || 1, url, driveId };
      if (i < 0) docs.push(entry); else docs[i] = entry;
      tx.update(o, { docs, attachmentCount: docs.length, updatedAt: serverTimestamp(), updatedBy: me.uid });
    }
    tx.update(doc(db, 'attachments', a._id), { cloud: 'done', claim: null, driveId, url, data: '', parts: 1, updatedAt: serverTimestamp(), updatedBy: me.uid });
  });
  if (partIds.length) { const b = writeBatch(db); partIds.forEach(id => b.delete(doc(db, 'attachments', id))); await b.commit(); }
}
/** تجهيز المستندات القديمة (المحفوظة داخل قاعدة البيانات) للنقل */
export async function queueOldAttachments() {
  const snap = await getDocs(collection(db, 'attachments')), old = snap.docs.filter(d => { const x = d.data(); return !x.cloud && x.data && x.ownerCol !== 'part'; });
  for (let i = 0; i < old.length; i += 400) { const b = writeBatch(db); old.slice(i, i + 400).forEach(d => b.update(d.ref, { cloud: 'wait', claim: null })); await b.commit(); }
  return old.length;
}

/* ---------------- النسخ المشتركة للتعديل (shared) ---------------- */

/**
 * النسخ المفتوحة للتعديل على الشاشة الرئيسية.
 * المدير يرى كل النسخ المفتوحة، والمدرس يرى ما ثُبّت لكل المدرسين أو له بالاسم (audience).
 * عند إنهاء التعديل تُفرّغ audience فتختفي النسخة من شاشات المدرسين.
 */
export function watchShared(me, fn, e) {
  if (me && me.role === 'Admin') return watch(query(collection(db, 'shared'), where('status', '==', 'open')), fn, e);
  return watch(query(collection(db, 'shared'), where('audience', 'array-contains-any', ['all', me.uid])), rows => fn(rows.filter(r => r.status === 'open')), e);
}

/** المدير يغيّر من تظهر لهم نسخة مثبتة: ['all'] أو معرّفات مدرسين */
export function setSharedAudience(id, audience) {
  return write(() => updateDoc(doc(db, 'shared', id), { audience }), 'setSharedAudience', 8000);
}

const tooBig = (content) => {
  if (contentBytes(content) > MAX_SHARED_BYTES) throw new Error('حجم النسخة أكبر من المسموح (حوالي 1 ميجابايت). احذف بعض الصور ثم أعد المحاولة.');
};

/**
 * المدير يثبّت نسخة للتعديل: ينشئ النسخة المشتركة ويحفظها في الملفات المحفوظة (documents) بنفس الوقت.
 * docData: بيانات سجل الملفات المحفوظة (جديد إن لم يُعطَ docId موجود)
 */
export async function pinShared(me, { kind, title, subtitle = '', content, docId, docData, isNewDoc, audience = ['all'], extra = {} }) {
  tooBig(content);
  const sref = doc(collection(db, 'shared'));
  const dref = docId ? doc(db, 'documents', docId) : doc(collection(db, 'documents'));
  const stamp = { updatedAt: serverTimestamp(), updatedBy: me.uid, updatedByName: me.name };
  const result = await write(() => {
    const b = writeBatch(db);
    b.set(sref, {
      kind, title, subtitle, content, docId: dref.id, rev: 1, status: 'open', editors: [], audience, ...extra,
      createdBy: me.uid, createdByName: me.name, createdAt: serverTimestamp(), ...stamp
    });
    const meta = { sharing: 'open', sharedId: sref.id, ...stamp };
    if (isNewDoc || !docId) b.set(dref, Object.assign({}, docData, meta, { createdBy: me.uid, createdByName: me.name, createdAt: serverTimestamp() }));
    else b.update(dref, Object.assign({}, docData || {}, meta));
    return b.commit();
  }, 'pinShared', 8000);
  return { id: sref.id, docId: dref.id, result };
}

/**
 * حفظ تعديل على نسخة مشتركة مع دمجه بما حفظه الآخرون منذ أن بدأ المستخدم (يحتاج اتصالاً).
 * يعيد { content, rev, conflicts, by } بعد الدمج.
 */
export async function saveShared(me, id, base, local) {
  if (navigator.onLine === false) throw new Error('offline');
  const r = doc(db, 'shared', id);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(r);
      if (!snap.exists() || snap.data().status !== 'open') throw new Error('closed');
      const remote = snap.data();
      const { value, conflicts } = merge3(base, local, remote.content);
      tooBig(value);
      const rev = (remote.rev || 0) + 1;
      // آخر تعديل لكل شخص، وأي تعديل جديد يلغي «أنهيت تعديلاتي» حتى يؤكدها من جديد
      const who = { name: me.name || '', at: serverTimestamp() };
      const upd = { content: value, rev, updatedAt: serverTimestamp(), updatedBy: me.uid, updatedByName: me.name, editors: arrayUnion(me.name), [`activity.${me.uid}`]: who };
      if (remote.done && remote.done[me.uid]) upd[`done.${me.uid}`] = null;
      tx.update(r, upd);
      return { content: value, rev, conflicts };
    });
  } catch (e) {
    // المدرس لا يقرأ النسخة بعد إنهائها أو بعد إزالته ممن تظهر لهم: تُعامل كنسخة مغلقة
    if (e && e.code === 'permission-denied' && me.role !== 'Admin') throw new Error('closed');
    throw e;
  }
}

/** المدرس يعلن أنه أنهى تعديلاته على النسخة المثبتة (أو يتراجع: done=false) */
export function markSharedDone(me, id, done = true) {
  return write(() => updateDoc(doc(db, 'shared', id), { [`done.${me.uid}`]: done ? { name: me.name || '', at: serverTimestamp() } : null }), 'markSharedDone', 8000);
}

/**
 * المدير ينهي التعديل: يقرأ آخر نسخة، ويحفظها نهائياً في الملفات المحفوظة، ويغلق النسخة المشتركة.
 * finalData(content, shared) تعيد بيانات سجل الملفات المحفوظة النهائية.
 */
export async function finishShared(me, id, finalData) {
  if (navigator.onLine === false) throw new Error('offline');
  const r = doc(db, 'shared', id);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(r);
    if (!snap.exists()) throw new Error('closed');
    const sh = snap.data();
    const dref = doc(db, 'documents', sh.docId);
    const data = finalData(sh.content, sh);
    tx.update(dref, Object.assign(data, {
      sharing: 'closed', sharedEditors: sh.editors || [], updatedAt: serverTimestamp(), updatedBy: me.uid, updatedByName: me.name
    }));
    tx.update(r, { status: 'closed', audience: [], closedAt: serverTimestamp(), closedBy: me.uid, closedByName: me.name });
    return { docId: sh.docId, content: sh.content, editors: sh.editors || [] };
  });
}

