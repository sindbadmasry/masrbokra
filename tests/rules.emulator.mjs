// اختبار قواعد الأمان على Firebase Emulator: npm run test:rules
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, deleteDoc, addDoc, collection, getDocs, query, where, writeBatch } from 'firebase/firestore';
import fs from 'fs';

const env = await initializeTestEnvironment({
  projectId: 'demo-masrbokra',
  firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 }
});

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('ok  ', name); }
  catch (e) { fail++; console.log('FAIL', name, '-', e.message.split('\n')[0]); }
}

const admin = env.authenticatedContext('a1').firestore();
const teacher = env.authenticatedContext('t1').firestore();
const stranger = env.authenticatedContext('x9').firestore();
const anon = env.unauthenticatedContext().firestore();

// ---- الإعداد الأول ----
await t('أول مستخدم ينشئ نفسه مديراً مع علامة الإعداد', async () => {
  const b = writeBatch(admin);
  b.set(doc(admin, 'users/a1'), { username: 'admin', name: 'المدير', role: 'Admin' });
  b.set(doc(admin, 'meta/setup'), { by: 'a1' });
  await assertSucceeds(b.commit());
});
await t('بعد الإعداد لا يستطيع أحد آخر جعل نفسه مديراً', async () => {
  const b = writeBatch(stranger);
  b.set(doc(stranger, 'users/x9'), { role: 'Admin', name: 'x' });
  await assertFails(b.commit());
  await assertFails(setDoc(doc(stranger, 'users/x9'), { role: 'Admin', name: 'x' }));
});
await t('المدير ينشئ ملف مدرس', () => assertSucceeds(setDoc(doc(admin, 'users/t1'), { username: 'mohamed', name: 'محمد', role: 'Teacher' })));
await t('علامة الإعداد مقروءة للجميع', () => assertSucceeds(getDoc(doc(anon, 'meta/setup'))));

// ---- المستخدمون ----
await t('المدرس يقرأ المستخدمين', () => assertSucceeds(getDocs(collection(teacher, 'users'))));
await t('المدرس لا يرفع صلاحيته', () => assertFails(updateDoc(doc(teacher, 'users/t1'), { role: 'Admin' })));
await t('المستخدم يقرأ ملفه هو فقط حتى لو لم يكن عضواً', async () => { await assertSucceeds(getDoc(doc(stranger, 'users/x9'))); await assertFails(getDoc(doc(stranger, 'users/a1'))); });
await t('حساب بلا ملف لا يقرأ شيئاً', () => assertFails(getDocs(collection(stranger, 'students'))));
await t('غير المسجل لا يقرأ', () => assertFails(getDocs(collection(anon, 'users'))));

// ---- الطلاب ----
await t('المدير يضيف طالب', () => assertSucceeds(setDoc(doc(admin, 'students/1'), { id: '1', name: 'أحمد', currentLevel: 'أول' })));
await t('المدرس لا يضيف طالب', () => assertFails(setDoc(doc(teacher, 'students/2'), { id: '2', name: 'x' })));
await t('المدرس يعدل المستوى فقط', () => assertSucceeds(updateDoc(doc(teacher, 'students/1'), { newLevel: 'ثاني', updatedBy: 't1' })));
await t('المدرس لا يعدل الاسم', () => assertFails(updateDoc(doc(teacher, 'students/1'), { name: 'تغيير' })));
await t('المدرس لا يحذف طالب', () => assertFails(deleteDoc(doc(teacher, 'students/1'))));

// ---- الحضور ----
const att = { date: '2026-12-08', studentIds: ['1'], programs: ['تعليم'], teacherNames: ['محمد'], teacherUids: ['t1'], createdBy: 't1' };
await t('المدرس يسجل حضور باسمه', () => assertSucceeds(addDoc(collection(teacher, 'attendance'), att)));
await t('المدرس لا يسجل حضور باسم غيره', () => assertFails(addDoc(collection(teacher, 'attendance'), { ...att, createdBy: 'a1' })));
await t('تاريخ غير صالح مرفوض', () => assertFails(addDoc(collection(teacher, 'attendance'), { ...att, date: '8/12/2026' })));
await t('قائمة طلاب فارغة مرفوضة', () => assertFails(addDoc(collection(teacher, 'attendance'), { ...att, studentIds: [] })));
await t('المدرس يقرأ الحضور بفترة', () => assertSucceeds(getDocs(query(collection(teacher, 'attendance'), where('date', '>=', '2026-12-01'), where('date', '<=', '2026-12-31')))));
await t('المدرس لا يحذف سجل حضور', async () => {
  const r = await addDoc(collection(teacher, 'attendance'), att);
  await assertFails(deleteDoc(doc(teacher, 'attendance', r.id)));
  await assertSucceeds(deleteDoc(doc(admin, 'attendance', r.id)));
});

// ---- الأداء والأنشطة ----
await t('المدرس يسجل أداء ونشاط جديد بدفعة واحدة', async () => {
  const b = writeBatch(teacher);
  b.set(doc(collection(teacher, 'activities')), { program: 'تعليم', keyword: 'قراءة', level: '', createdBy: 't1' });
  b.set(doc(collection(teacher, 'performance')), { date: '2026-12-08', program: 'تعليم', items: [], teacherUid: 't1', teacher: 'محمد', createdBy: 't1' });
  await assertSucceeds(b.commit());
});
await t('المدرس لا يسجل أداء باسم غيره', () => assertFails(addDoc(collection(teacher, 'performance'), { date: '2026-12-08', program: 'x', teacherUid: 'a1', createdBy: 't1' })));

// ---- الإجازات ----
const leave = { teacherUid: 't1', teacher: 'محمد', date: '2026-12-20', type: 'عارضة', status: 'Pending', createdBy: 't1' };
let leaveId;
await t('المدرس يقدم طلب إجازة معلق', async () => { const r = await assertSucceeds(addDoc(collection(teacher, 'leaves'), leave)); leaveId = r.id; });
await t('المدرس لا يقدم إجازة معتمدة لنفسه', () => assertFails(addDoc(collection(teacher, 'leaves'), { ...leave, status: 'Approved' })));
await t('المدرس لا يقدم إجازة لغيره', () => assertFails(addDoc(collection(teacher, 'leaves'), { ...leave, teacherUid: 'a1' })));
await t('المدرس لا يعتمد طلبه', () => assertFails(updateDoc(doc(teacher, 'leaves', leaveId), { status: 'Approved' })));
await t('المدير يعتمد الطلب', () => assertSucceeds(updateDoc(doc(admin, 'leaves', leaveId), { status: 'Approved' })));
await t('المدير يسجل إجازة يدوية', () => assertSucceeds(addDoc(collection(admin, 'leaves'), { ...leave, status: 'Approved', createdBy: 'a1' })));
await t('المدرس يقرأ إجازاته فقط (استعلام بفلتر)', () => assertSucceeds(getDocs(query(collection(teacher, 'leaves'), where('teacherUid', '==', 't1')))));
await t('المدرس لا يقرأ كل الإجازات', () => assertFails(getDocs(collection(teacher, 'leaves'))));
await t('المدير يقرأ كل الإجازات', () => assertSucceeds(getDocs(collection(admin, 'leaves'))));

// ---- إيقاف الحساب ----
await t('الحساب الموقوف يفقد الوصول', async () => {
  await assertSucceeds(updateDoc(doc(admin, 'users/t1'), { active: false }));
  await assertFails(getDocs(collection(teacher, 'students')));
});
await t('المدير لا يحذف نفسه', () => assertFails(deleteDoc(doc(admin, 'users/a1'))));
await t('مجموعات غير معرفة مغلقة', () => assertFails(setDoc(doc(admin, 'other/x'), { a: 1 })));

console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup();
process.exit(fail ? 1 : 0);
