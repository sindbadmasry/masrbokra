// اختبار قواعد الأمان على Firebase Emulator: npm run test:rules
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, deleteDoc, addDoc, collection, getDocs, query, where, writeBatch, serverTimestamp } from 'firebase/firestore';
import fs from 'fs';

const env = await initializeTestEnvironment({
  projectId: 'demo-masrbokra',
  firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: +(process.env.RULES_PORT || 8080) }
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

// ---- اختيارات الأداء اليومي (في مجموعة الأنشطة: kind/order/hidden) ----
let choiceId;
await t('المدير يستورد اختيارات بأنواعها وترتيبها', async () => {
  const b = writeBatch(admin);
  const ref = doc(collection(admin, 'activities'));
  choiceId = ref.id;
  b.set(ref, { kind: 'activity', program: 'بروك', level: 'الوحدة الأولى', keyword: 'درس 1', order: 10, source: 'brooke', createdBy: 'a1' });
  b.set(doc(collection(admin, 'activities')), { kind: 'method', program: '', level: 'العرض والمشاهدة', keyword: 'عرض صور', order: 10, createdBy: 'a1' });
  await assertSucceeds(b.commit());
});
await t('المدرس يسجل أداءً بالاختيارات (الفترة والعدد والأساليب والمعوقات وقصص النجاح)', () => assertSucceeds(addDoc(collection(teacher, 'performance'), {
  date: '2026-12-09', program: 'بروك', items: [{ keyword: 'درس 1', level: 'الوحدة الأولى' }], session: 'مسائي', kids: 25,
  methods: ['عرض صور'], outcomes: ['تفاعل الأولاد بحماس'], issues: ['عدم وجود شاشة عرض'],
  stories: [{ studentId: '1', name: 'أحمد', progress: 'انتقل إلى مستوى أعلى', text: '' }], achievements: 'رسم الأولاد', teacherUid: 't1', teacher: 'محمد', createdBy: 't1'
})));
await t('المدرس لا يخفي اختياراً ولا يعدله', () => assertFails(updateDoc(doc(teacher, 'activities', choiceId), { hidden: true })));
await t('المدرس لا يحذف اختياراً', () => assertFails(deleteDoc(doc(teacher, 'activities', choiceId))));
await t('المدير يرتب ويخفي الاختيارات', () => assertSucceeds(updateDoc(doc(admin, 'activities', choiceId), { order: 20, hidden: true })));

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

// ---- النقل من النظام القديم: المدير يكتب سجلات باسم المدرسين ----
await t('المدير يسجل حضوراً باسم مدرس (نقل/استرجاع)', () => assertSucceeds(setDoc(doc(admin, 'attendance/legacy-1'), { date: '2026-03-01', studentIds: ['1'], teacherUids: ['t1'], createdBy: 't1' })));
await t('المدير يسجل أداء مدرس', () => assertSucceeds(setDoc(doc(admin, 'performance/legacy-1'), { date: '2026-03-01', program: 'فن', items: [], teacherUid: 't1', createdBy: 't1' })));
await t('المدير يضيف نشاطاً باسم غيره', () => assertSucceeds(setDoc(doc(admin, 'activities/legacy-1'), { program: 'فن', keyword: 'رسم', createdBy: 't1' })));
await t('حتى المدير لا يسجل حضوراً بتاريخ غير صالح', () => assertFails(setDoc(doc(admin, 'attendance/legacy-2'), { date: '1/3/2026', studentIds: ['1'], createdBy: 'a1' })));
await t('المدرس لا يسجل أداء باسم غيره', () => assertFails(addDoc(collection(teacher, 'performance'), { date: '2026-03-01', program: 'فن', items: [], teacherUid: 'a1', createdBy: 't1' })));
await t('المدرس لا يسجل حضوراً باسم غيره', () => assertFails(addDoc(collection(teacher, 'attendance'), { date: '2026-03-01', studentIds: ['1'], createdBy: 'a1' })));

// ---- الشؤون الإدارية والمالية ----
const finance = env.authenticatedContext('f1').firestore();
await t('المدير يمنح صلاحية المالية لمحاسب', () => assertSucceeds(setDoc(doc(admin, 'users/f1'), { username: 'acc', name: 'المحاسب', role: 'Teacher', canManageFinance: true })));
const req = { type: 'سلفة', title: 'سلفة', amount: 500, installments: 2, requesterUid: 't1', requesterName: 'محمد', status: 'Pending', createdBy: 't1' };
let reqId;
await t('الموظف يقدم طلباً باسمه', async () => { const r = await assertSucceeds(addDoc(collection(teacher, 'requests'), req)); reqId = r.id; });
await t('الموظف لا يقدم طلباً معتمداً', () => assertFails(addDoc(collection(teacher, 'requests'), { ...req, status: 'Approved' })));
await t('الموظف لا يقدم طلباً باسم غيره', () => assertFails(addDoc(collection(teacher, 'requests'), { ...req, requesterUid: 'a1' })));
await t('مبلغ سالب مرفوض', () => assertFails(addDoc(collection(teacher, 'requests'), { ...req, amount: -5 })));
await t('الموظف يلغي طلبه المعلق', async () => {
  const r = await addDoc(collection(teacher, 'requests'), req);
  await assertSucceeds(updateDoc(doc(teacher, 'requests', r.id), { status: 'Cancelled' }));
});
await t('الموظف لا يعتمد طلبه', () => assertFails(updateDoc(doc(teacher, 'requests', reqId), { status: 'Approved' })));
await t('الموظف لا يغير صاحب الطلب', () => assertFails(updateDoc(doc(teacher, 'requests', reqId), { requesterUid: 'a1' })));
await t('الموظف يقرأ طلباته فقط', async () => {
  await assertSucceeds(getDocs(query(collection(teacher, 'requests'), where('requesterUid', '==', 't1'))));
  await assertFails(getDocs(collection(teacher, 'requests')));
});
await t('المحاسب يعتمد الطلب', () => assertSucceeds(updateDoc(doc(finance, 'requests', reqId), { status: 'Approved' })));
await t('الموظف لا يعدل طلباً بعد اعتماده', () => assertFails(updateDoc(doc(teacher, 'requests', reqId), { status: 'Cancelled' })));

const claim = { category: 'مواصلات', amount: 120, description: 'x', requesterUid: 't1', status: 'Pending', createdBy: 't1', date: '2026-12-08' };
await t('الموظف يقدم مطالبة مالية', () => assertSucceeds(addDoc(collection(teacher, 'claims'), claim)));
await t('مطالبة بمبلغ صفر مرفوضة', () => assertFails(addDoc(collection(teacher, 'claims'), { ...claim, amount: 0 })));
await t('مطالبة بمبلغ نصي مرفوضة', () => assertFails(addDoc(collection(teacher, 'claims'), { ...claim, amount: '120' })));

await t('المحاسب يضيف بيانات موظف', () => assertSucceeds(setDoc(doc(finance, 'employees/e1'), { name: 'محمد', uid: 't1', baseSalary: 3000 })));
await t('الموظف يقرأ ملفه الوظيفي فقط', async () => {
  await assertSucceeds(getDoc(doc(teacher, 'employees/e1')));
  await assertSucceeds(setDoc(doc(finance, 'employees/e2'), { name: 'آخر', uid: 'zz', baseSalary: 9000 }));
  await assertFails(getDoc(doc(teacher, 'employees/e2')));
  await assertFails(getDocs(collection(teacher, 'employees')));
});
await t('حذف ملف موظف للمدير فقط', async () => {
  await assertSucceeds(setDoc(doc(finance, 'employees/gone'), { name: 'خطأ', baseSalary: 0 }));
  await assertFails(deleteDoc(doc(finance, 'employees/gone')));
  await assertSucceeds(deleteDoc(doc(admin, 'employees/gone')));
});
await t('الموظف لا يعدل راتبه', () => assertFails(updateDoc(doc(teacher, 'employees/e1'), { baseSalary: 99999 })));
await t('المدرس العادي لا يرى الخزينة', () => assertFails(getDocs(collection(teacher, 'transactions'))));
await t('المحاسب يسجل حركة خزينة', () => assertSucceeds(addDoc(collection(finance, 'transactions'), { date: '2026-12-08', type: 'income', amount: 1000, category: 'تبرعات' })));
await t('حركة خزينة بنوع غير صالح مرفوضة', () => assertFails(addDoc(collection(finance, 'transactions'), { date: '2026-12-08', type: 'gift', amount: 1000 })));
await t('حركة خزينة بمبلغ سالب مرفوضة', () => assertFails(addDoc(collection(finance, 'transactions'), { date: '2026-12-08', type: 'expense', amount: -1 })));
await t('المحاسب يحفظ كشف مرتبات وقسائم', async () => {
  const b = writeBatch(finance);
  b.set(doc(finance, 'payrolls/2026-12'), { month: '2026-12', status: 'approved', lines: [] });
  b.set(doc(finance, 'payslips/2026-12_e1'), { month: '2026-12', employeeId: 'e1', employeeUid: 't1', net: 3000 });
  b.set(doc(finance, 'payslips/2026-12_e2'), { month: '2026-12', employeeId: 'e2', employeeUid: 'zz', net: 9000 });
  await assertSucceeds(b.commit());
});
await t('الموظف يرى قسيمة مرتبه فقط ولا يرى الكشف المجمع', async () => {
  await assertSucceeds(getDocs(query(collection(teacher, 'payslips'), where('employeeUid', '==', 't1'))));
  await assertFails(getDoc(doc(teacher, 'payslips/2026-12_e2')));
  await assertFails(getDoc(doc(teacher, 'payrolls/2026-12')));
});
await t('الموظف يرى خصوماته وسلفه فقط', async () => {
  await assertSucceeds(addDoc(collection(finance, 'adjustments'), { employeeId: 'e1', employeeUid: 't1', kind: 'deduction', amount: 50, month: '2026-12' }));
  await assertSucceeds(getDocs(query(collection(teacher, 'adjustments'), where('employeeUid', '==', 't1'))));
  await assertFails(getDocs(collection(teacher, 'advances')));
});
await t('المدرس لا يرى الصادر والوارد ولا الإعدادات المالية', async () => {
  await assertFails(getDocs(collection(teacher, 'correspondence')));
  await assertFails(getDoc(doc(teacher, 'meta/finance')));
  await assertSucceeds(setDoc(doc(finance, 'meta/finance'), { openingBalance: 0 }));
});
await t('النماذج والمستندات: للمالية فقط وبصيغة صحيحة', async () => {
  await assertSucceeds(setDoc(doc(finance, 'documents/d1'), { type: 'budget', tables: { main: { sections: [] } } }));
  await assertSucceeds(getDoc(doc(admin, 'documents/d1')));
  await assertFails(setDoc(doc(finance, 'documents/d2'), { type: 'budget' }));
  await assertFails(getDoc(doc(teacher, 'documents/d1')));
  await assertFails(setDoc(doc(teacher, 'documents/d3'), { type: 'budget', tables: {} }));
  await assertSucceeds(deleteDoc(doc(finance, 'documents/d1')));
});
await t('المحاسب لا يغير صلاحيات المستخدمين', () => assertFails(updateDoc(doc(finance, 'users/t1'), { role: 'Admin' })));

// ---- النسخ المثبتة للتعديل المشترك ----
const shared = { kind: 'report', title: 'تقرير', status: 'open', rev: 1, editors: [], audience: ['all'], content: { parts: { a: '<p>x</p>' }, order: ['a'] }, createdBy: 'a1' };
const edit = (uid, extra = {}) => ({ content: { parts: { a: '<p>y</p>' }, order: ['a'] }, rev: 2, updatedBy: uid, updatedByName: 'م', editors: ['م'], ...extra });
await t('المدير فقط يثبّت نسخة للتعديل', async () => {
  await assertSucceeds(setDoc(doc(admin, 'shared/s1'), shared));
  await assertFails(setDoc(doc(teacher, 'shared/s2'), shared));
  await assertFails(setDoc(doc(finance, 'shared/s3'), shared));
  await assertFails(setDoc(doc(admin, 'shared/s4'), { ...shared, kind: 'other' }));
  await assertFails(setDoc(doc(admin, 'shared/s5'), { ...shared, status: 'closed' }));
});
await t('المدرس يقرأ النسخة ويعدّل محتواها باسمه فقط', async () => {
  await assertSucceeds(getDoc(doc(teacher, 'shared/s1')));
  await assertSucceeds(getDocs(query(collection(teacher, 'shared'), where('audience', 'array-contains-any', ['all', 't1']))));
  await assertSucceeds(updateDoc(doc(teacher, 'shared/s1'), edit('t1')));
  await assertFails(updateDoc(doc(teacher, 'shared/s1'), edit('a1')));
  await assertFails(updateDoc(doc(teacher, 'shared/s1'), edit('t1', { title: 'تغيير' })));
  await assertFails(updateDoc(doc(teacher, 'shared/s1'), edit('t1', { status: 'closed' })));
  await assertFails(updateDoc(doc(teacher, 'shared/s1'), edit('t1', { content: 'نص' })));
  await assertFails(deleteDoc(doc(teacher, 'shared/s1')));
  await assertFails(getDocs(collection(anon, 'shared')));
});
await t('«أنهيت تعديلاتي»: المدرس يعلنها أو يتراجع عنها باسمه فقط', async () => {
  await assertSucceeds(updateDoc(doc(teacher, 'shared/s1'), { 'done.t1': { name: 'م', at: serverTimestamp() } }));
  await assertSucceeds(updateDoc(doc(teacher, 'shared/s1'), { 'done.t1': null }));
  await assertFails(updateDoc(doc(teacher, 'shared/s1'), { 'done.a1': { name: 'x' } }));
  await assertSucceeds(updateDoc(doc(teacher, 'shared/s1'), edit('t1', { 'activity.t1': { name: 'م' }, 'done.t1': null })));
  await assertFails(updateDoc(doc(teacher, 'shared/s1'), edit('t1', { 'activity.a1': { name: 'م' } })));
  await assertFails(updateDoc(doc(teacher, 'shared/s1'), { 'done.t1': true, title: 'x' }));
});
await t('بعد إنهاء التعديل لا يعدّل المدرس', async () => {
  await assertSucceeds(updateDoc(doc(admin, 'shared/s1'), { status: 'closed' }));
  await assertFails(updateDoc(doc(teacher, 'shared/s1'), edit('t1')));
  await assertSucceeds(deleteDoc(doc(admin, 'shared/s1')));
});

// ---- التثبيت لمدرسين بعينهم (audience) ----
await t('المدير يثبّت لكل المدرسين أو لمدرس بعينه', async () => {
  await assertSucceeds(setDoc(doc(admin, 'shared/all1'), { ...shared, audience: ['all'] }));
  await assertSucceeds(setDoc(doc(admin, 'shared/mine1'), { ...shared, audience: ['t1'] }));
  await assertSucceeds(setDoc(doc(admin, 'shared/other1'), { ...shared, audience: ['t7'] }));
  await assertFails(setDoc(doc(admin, 'shared/bad1'), { ...shared, audience: 't1' }));
});
await t('نسخة قديمة بدون audience: لا يراها المدرس حتى يضيف لها المدير «كل المدرسين»', async () => {
  const { audience, ...old } = shared;
  await assertSucceeds(setDoc(doc(admin, 'shared/old1'), old));
  await assertFails(getDoc(doc(teacher, 'shared/old1')));
  await assertFails(updateDoc(doc(teacher, 'shared/old1'), edit('t1')));
  await assertSucceeds(updateDoc(doc(admin, 'shared/old1'), { audience: ['all'] }));
  await assertSucceeds(getDoc(doc(teacher, 'shared/old1')));
  await assertSucceeds(deleteDoc(doc(admin, 'shared/old1')));
});
await t('المدرس يرى ما ثُبّت له ولكل المدرسين فقط', async () => {
  const snap = await assertSucceeds(getDocs(query(collection(teacher, 'shared'), where('audience', 'array-contains-any', ['all', 't1']))));
  const ids = snap.docs.map(d => d.id).sort();
  if (JSON.stringify(ids) !== JSON.stringify(['all1', 'mine1'])) throw new Error('ids ' + ids);
  await assertFails(getDoc(doc(teacher, 'shared/other1')));
  await assertFails(getDocs(query(collection(teacher, 'shared'), where('status', '==', 'open'))));
  await assertFails(getDocs(collection(teacher, 'shared')));
  await assertFails(getDocs(query(collection(teacher, 'shared'), where('audience', 'array-contains-any', ['all', 't7']))));
  await assertSucceeds(getDocs(query(collection(admin, 'shared'), where('status', '==', 'open'))));
});
await t('المدرس يعدّل ما ثُبّت له فقط ولا يغيّر من تظهر لهم', async () => {
  await assertSucceeds(updateDoc(doc(teacher, 'shared/mine1'), edit('t1')));
  await assertFails(updateDoc(doc(teacher, 'shared/other1'), edit('t1')));
  await assertFails(updateDoc(doc(teacher, 'shared/mine1'), edit('t1', { audience: ['all'] })));
});
await t('المدير يغيّر من تظهر لهم النسخة، وبعد الإنهاء تختفي من استعلام المدرس', async () => {
  await assertSucceeds(updateDoc(doc(admin, 'shared/other1'), { audience: ['t7', 't1'] }));
  await assertSucceeds(getDoc(doc(teacher, 'shared/other1')));
  await assertSucceeds(updateDoc(doc(admin, 'shared/mine1'), { status: 'closed', audience: [] }));
  const snap = await getDocs(query(collection(teacher, 'shared'), where('audience', 'array-contains-any', ['all', 't1'])));
  if (snap.docs.some(d => d.id === 'mine1')) throw new Error('closed copy still listed');
  await assertFails(getDoc(doc(teacher, 'shared/mine1')));
  for (const id of ['all1', 'mine1', 'other1']) await assertSucceeds(deleteDoc(doc(admin, 'shared/' + id)));
});

// ---- تعيين المدير كلمة مرور جديدة (حساب دخول بديل) ----
const alias = env.authenticatedContext('t1b').firestore();
await t('المدير يعيّن كلمة مرور: حساب الدخول الجديد يعمل بهوية المدرس', async () => {
  await assertFails(getDocs(collection(alias, 'students')));
  await assertSucceeds(setDoc(doc(admin, 'users/t1b'), { aliasOf: 't1', username: 'teacher' }));
  await assertSucceeds(updateDoc(doc(admin, 'users/t1'), { loginUid: 't1b', loginSeq: 1 }));
  await assertSucceeds(setDoc(doc(admin, 'logins/teacher'), { email: 'teacher.login1@masrbokra.app' }));
  await assertSucceeds(getDocs(collection(alias, 'students')));
  await assertSucceeds(addDoc(collection(alias, 'attendance'), att));
  await assertFails(addDoc(collection(alias, 'attendance'), { ...att, createdBy: 't1b' }));
  await assertSucceeds(getDocs(query(collection(alias, 'leaves'), where('teacherUid', '==', 't1'))));
});
await t('النسخة المثبتة للمدرس تظهر له ويعدّلها من حساب الدخول الجديد', async () => {
  await assertSucceeds(setDoc(doc(admin, 'shared/forT1'), { ...shared, audience: ['t1'] }));
  const snap = await assertSucceeds(getDocs(query(collection(alias, 'shared'), where('audience', 'array-contains-any', ['all', 't1']))));
  if (!snap.docs.some(d => d.id === 'forT1')) throw new Error('not listed');
  await assertSucceeds(updateDoc(doc(alias, 'shared/forT1'), edit('t1')));
  await assertFails(updateDoc(doc(alias, 'shared/forT1'), edit('t1b')));
  await assertSucceeds(deleteDoc(doc(admin, 'shared/forT1')));
});
await t('حساب الدخول القديم يتوقف بعد تعيين كلمة المرور', async () => {
  await assertFails(getDocs(collection(teacher, 'students')));
  await assertSucceeds(getDoc(doc(teacher, 'users/t1')));
});
await t('بريد الدخول يُقرأ بدون تسجيل ولا يُكتب إلا من المدير', async () => {
  await assertSucceeds(getDoc(doc(anon, 'logins/teacher')));
  await assertFails(getDocs(collection(anon, 'logins')));
  await assertFails(setDoc(doc(alias, 'logins/teacher'), { email: 'x@y.z' }));
  await assertFails(updateDoc(doc(alias, 'users/t1'), { loginUid: 't1' }));
  await assertFails(setDoc(doc(alias, 'users/t9'), { aliasOf: 'a1' }));
});
await t('ملف دخول بديل يشير لحساب آخر لا يمنح صلاحياته', async () => {
  // ملف aliasOf لمدير بدون أن يكون loginUid للمدير = لا عضوية
  await assertSucceeds(setDoc(doc(admin, 'users/evil'), { aliasOf: 'a1' }));
  const evil = env.authenticatedContext('evil').firestore();
  await assertFails(getDocs(collection(evil, 'students')));
  await assertSucceeds(deleteDoc(doc(admin, 'users/evil')));
});
await t('إرجاع الدخول الأصلي', async () => {
  await assertSucceeds(updateDoc(doc(admin, 'users/t1'), { loginUid: 't1' }));
  await assertSucceeds(getDocs(collection(teacher, 'students')));
  await assertFails(getDocs(collection(alias, 'students')));
});

// ---- الحضور بالموقع (بديل البصمة) ----
{
  const W = { lat: 29.95, lng: 31.25, radius: 150, cosLat: Math.cos(29.95 * Math.PI / 180) };
  const now = new Date(Date.now() + 2 * 3600e3); // تاريخ اليوم بتوقيت مصر
  const today = now.toISOString().slice(0, 10);
  const old = '2026-01-01';
  const rec = (o = {}) => Object.assign({ uid: 't1', name: 'محمد', date: today, time: '08:00', lat: 29.9505, lng: 31.2502, accuracy: 20, distance: 60, inside: true, status: 'Approved', note: '', createdAt: serverTimestamp() }, o);
  await t('المدرس لا يحدد مكان العمل', () => assertFails(setDoc(doc(teacher, 'meta/workplace'), W)));
  await t('المدير يحدد مكان العمل بنطاق صحيح فقط', async () => {
    await assertFails(setDoc(doc(admin, 'meta/workplace'), Object.assign({}, W, { radius: 5000 })));
    await assertSucceeds(setDoc(doc(admin, 'meta/workplace'), W));
  });
  await t('المدرس يقرأ مكان العمل', () => assertSucceeds(getDoc(doc(teacher, 'meta/workplace'))));
  await t('حضور معتمد من خارج النطاق مرفوض', () => assertFails(setDoc(doc(teacher, `checkins/t1_${today}`), rec({ lat: 29.96, distance: 1113 }))));
  await t('حضور لتاريخ سابق مرفوض', () => assertFails(setDoc(doc(teacher, `checkins/t1_${old}`), rec({ date: old }))));
  await t('حضور باسم مدرس آخر مرفوض', () => assertFails(setDoc(doc(teacher, `checkins/x9_${today}`), rec({ uid: 'x9' }))));
  await t('طلب حضور من خارج المكان (معلق) مسموح', () => assertSucceeds(setDoc(doc(teacher, `checkins/t1_${today}`), rec({ lat: 29.96, distance: 1113, inside: false, status: 'Pending', note: 'مأمورية' }))));
  await t('المدرس يعيد المحاولة من داخل المكان فيُعتمد', () => assertSucceeds(setDoc(doc(teacher, `checkins/t1_${today}`), rec())));
  await t('بعد الاعتماد لا يعدل المدرس سجله', () => assertFails(setDoc(doc(teacher, `checkins/t1_${today}`), rec({ time: '07:00' }))));
  await t('المدرس يقرأ سجلاته فقط', async () => {
    await assertSucceeds(getDocs(query(collection(teacher, 'checkins'), where('uid', '==', 't1'))));
    await assertFails(getDocs(collection(teacher, 'checkins')));
  });
  await t('المدير يقبل أو يرفض ويقرأ الكل', async () => {
    await assertSucceeds(updateDoc(doc(admin, `checkins/t1_${today}`), { status: 'Rejected', decidedBy: 'a1' }));
    await assertSucceeds(getDocs(collection(admin, 'checkins')));
  });
  await t('«حاضر» لا يُنشأ بدون حضور معتمد', async () => {
    const yb = writeBatch(teacher);
    yb.set(doc(teacher, `checkins/t1_${today}`), rec({ lat: 29.96, distance: 1113, inside: false, status: 'Pending' }));
    yb.set(doc(teacher, `presence/t1_${today}`), { uid: 't1', name: 'محمد', date: today });
    await assertFails(yb.commit());
  });
  await t('المدير يقبل فيُنشأ «حاضر»، والأعضاء يقرؤونه', async () => {
    const b = writeBatch(admin);
    b.update(doc(admin, `checkins/t1_${today}`), { status: 'Approved' });
    b.set(doc(admin, `presence/t1_${today}`), { uid: 't1', name: 'محمد', date: today });
    await assertSucceeds(b.commit());
    await assertSucceeds(getDocs(query(collection(teacher, 'presence'), where('date', '==', today))));
  });
  await t('لا «حاضر» باسم مدرس آخر', () => assertFails(setDoc(doc(teacher, `presence/a1_${today}`), { uid: 'a1', name: 'x', date: today })));
  await t("تقويم الجمعية: المدير يضيف والجميع يقرأ", async () => {
    await assertSucceeds(setDoc(doc(admin, "calendar/c1"), { date: today, type: "extra", title: "اجتماع", audience: ["all"] }));
    await assertSucceeds(getDocs(collection(teacher, "calendar")));
  });
  await t("المدرس لا يضيف للتقويم، ولا نوع غير معروف", async () => {
    await assertFails(setDoc(doc(teacher, "calendar/c2"), { date: today, type: "holiday", title: "x" }));
    await assertFails(setDoc(doc(admin, "calendar/c3"), { date: today, type: "party", title: "x" }));
  });
  await t('المدير يغيّر خلفية الرئيسية، والمدرس يقرؤها ولا يغيّرها', async () => {
    await assertSucceeds(setDoc(doc(admin, 'meta/appearance'), { homeBg: 'custom', homeBgData: 'data:image/jpeg;base64,AAAA', festive: true }));
    await assertSucceeds(setDoc(doc(admin, 'meta/appearance'), { homeBg: 'purple' }, { merge: true }));
    await assertSucceeds(getDoc(doc(teacher, 'meta/appearance')));
    await assertFails(setDoc(doc(teacher, 'meta/appearance'), { homeBg: 'newyear' }, { merge: true }));
  });
  await t('خلفية بقيمة غير معروفة أو زينة بغير نعم/لا مرفوضة', async () => {
    await assertFails(setDoc(doc(admin, 'meta/appearance'), { homeBg: 'red' }, { merge: true }));
    await assertFails(setDoc(doc(admin, 'meta/appearance'), { festive: 'yes' }, { merge: true }));
    await assertFails(getDoc(doc(stranger, 'meta/appearance')));
  });
  await t("مواعيد الفترات مع مكان العمل (دمج)", () => assertSucceeds(setDoc(doc(admin, "meta/workplace"), { shifts: { morning: { start: "09:00", end: "14:00" } } }, { merge: true })));
  {
    const ago = (n) => new Date(now.getTime() - n * 86400e3).toISOString().slice(0, 10);
    const d2 = ago(2), d5 = ago(5);
    await t('بدون إنترنت: تسجيل حُفظ على الهاتف يُرفع بعد يومين', () => assertSucceeds(setDoc(doc(teacher, `checkins/t1_${d2}`), rec({ date: d2, deviceAt: Date.now() - 2 * 86400e3 }))));
    await t('بدون إنترنت: الرفع بعد أكثر من 3 أيام مرفوض', () => assertFails(setDoc(doc(teacher, `checkins/t1_${d5}`), rec({ date: d5 }))));
    await t('وقت الجهاز بغير رقم مرفوض', () => assertFails(setDoc(doc(teacher, `checkins/t1_${ago(1)}`), rec({ date: ago(1), deviceAt: 'x' }))));
    await t('المدير يغلق التسجيل بدون إنترنت فيُرفض الرفع المتأخر', async () => {
      await assertFails(setDoc(doc(admin, 'meta/workplace'), { offlineCheckin: 'no' }, { merge: true }));
      await assertSucceeds(setDoc(doc(admin, 'meta/workplace'), { offlineCheckin: false }, { merge: true }));
      await assertFails(setDoc(doc(teacher, `checkins/t1_${ago(1)}`), rec({ date: ago(1) })));
      await assertSucceeds(setDoc(doc(admin, 'meta/workplace'), { offlineCheckin: true }, { merge: true }));
      await assertSucceeds(setDoc(doc(teacher, `checkins/t1_${ago(1)}`), rec({ date: ago(1), status: 'Pending', inside: false })));
    });
  }
  await t('غير المسجل لا يسجل حضوراً', () => assertFails(setDoc(doc(anon, `checkins/t1_${today}`), rec({ status: 'Pending', inside: false }))));
}

// ---- إيقاف الحساب ----
// ---- النظام المالي الجديد ----
{
  const by = { createdBy: 'f1', createdAt: serverTimestamp() };
  const tx = (o = {}) => ({ date: '2025-03-10', period: '2025-03', type: 'expense', amount: 100, accountId: 'cash', lines: [], ...by, ...o });
  const put = (db, path, d) => setDoc(doc(db, path), d);
  await t('المدرس لا يقرأ أي مجموعة مالية جديدة', async () => {
    for (const c of ['accounts', 'items', 'parties', 'projects', 'receipts', 'cheques', 'settlements', 'budgets', 'tripSheets', 'assets', 'attachments', 'periods', 'auditLog']) await assertFails(getDocs(collection(teacher, c)));
  });
  await t('المحاسب يضيف حساباً وبنداً وجهة ومشروعاً', async () => {
    await assertSucceeds(put(finance, 'accounts/cash', { name: 'الخزنة', type: 'cash', openingBalance: 0 }));
    await assertSucceeds(put(finance, 'items/i1', { name: 'بند', kind: 'expense' }));
    await assertSucceeds(put(finance, 'parties/p1', { name: 'جهة', roles: ['funder'] }));
    await assertSucceeds(put(finance, 'projects/pr1', { name: 'مشروع', funders: [] }));
    await assertFails(put(finance, 'items/i2', { name: '', kind: 'expense' }));
    await assertFails(deleteDoc(doc(finance, 'items/i1')));
  });
  await t('حركة صحيحة تُقبل، والتحويل لنفس الحساب مرفوض', async () => {
    await assertSucceeds(put(finance, 'transactions/x1', tx()));
    await assertFails(put(finance, 'transactions/x2', tx({ type: 'transfer', toAccountId: 'cash' })));
    await assertSucceeds(put(finance, 'transactions/x2', tx({ type: 'transfer', toAccountId: 'bank' })));
    await assertFails(put(finance, 'transactions/x3', tx({ period: '2025-13' })));
  });
  await t('الحركة لا تُحذف حتى من المدير، وتُلغى بسبب فقط', async () => {
    await assertFails(deleteDoc(doc(admin, 'transactions/x1')));
    await assertFails(updateDoc(doc(finance, 'transactions/x1'), { void: true }));
    await assertSucceeds(updateDoc(doc(finance, 'transactions/x1'), { void: true, voidReason: 'خطأ' }));
  });
  await t('إقفال الشهر للمدير فقط ويمنع الإضافة والتعديل والنقل إليه', async () => {
    await assertFails(put(finance, 'periods/2025-04', { status: 'closed' }));
    await assertSucceeds(put(finance, 'transactions/x4', tx({ date: '2025-04-02', period: '2025-04' })));
    await assertSucceeds(put(admin, 'periods/2025-04', { status: 'closed' }));
    await assertFails(put(finance, 'transactions/x5', tx({ date: '2025-04-02', period: '2025-04' })));
    await assertFails(put(finance, 'transactions/x5', tx({ date: '2025-05-02', period: '2025-04' })));
    await assertFails(updateDoc(doc(finance, 'transactions/x4'), { amount: 5 }));
    await assertFails(updateDoc(doc(finance, 'transactions/x4'), { date: '2025-05-02', period: '2025-05' }));
    await assertSucceeds(updateDoc(doc(finance, 'transactions/x4'), { attachmentCount: 1 }));
    await assertSucceeds(put(admin, 'periods/2025-04', { status: 'open' }));
    await assertSucceeds(updateDoc(doc(finance, 'transactions/x4'), { amount: 5 }));
  });
  await t('دفعة كبيرة على خمسة شهور مختلفة تُقبل', async () => {
    const b = writeBatch(finance);
    for (let i = 0; i < 60; i++) { const m = `2024-0${1 + i % 5}`; b.set(doc(finance, `transactions/b${i}`), tx({ date: `${m}-05`, period: m })); }
    await assertSucceeds(b.commit());
  });
  await t('رقم الإيصال لا يتكرر في نفس الدفتر', async () => {
    const rc = (o = {}) => ({ book: 'cash', receiptNo: '10', date: '2025-03-01', amount: 50, ...by, ...o });
    await assertSucceeds(put(finance, 'receipts/cash_10', rc()));
    await assertFails(put(finance, 'receipts/cash_10', rc({ amount: 70 })));
    await assertFails(put(finance, 'receipts/other', rc()));
    await assertSucceeds(updateDoc(doc(finance, 'receipts/cash_10'), { void: true, voidReason: 'لاغي' }));
    await assertSucceeds(put(finance, 'receipts/inkind_10', rc({ book: 'inkind' })));
    await assertFails(deleteDoc(doc(admin, 'receipts/cash_10')));
  });
  await t('الشيك: رقم نصي وحالة معروفة', async () => {
    const c = { direction: 'in', chequeNo: '0012', date: '2025-03-01', amount: 10, status: 'received', allocations: [] };
    await assertSucceeds(put(finance, 'cheques/c1', c));
    await assertFails(put(finance, 'cheques/c2', { ...c, chequeNo: 12 }));
    await assertFails(put(finance, 'cheques/c2', { ...c, status: 'lost' }));
  });
  await t('التسوية المعتمدة لا يغيرها إلا المدير', async () => {
    const s = { projectId: 'pr1', period: '2025-03', status: 'draft', overrides: [] };
    await assertSucceeds(put(finance, 'settlements/pr1_2025-03', s));
    await assertFails(put(finance, 'settlements/x', s));
    await assertSucceeds(updateDoc(doc(finance, 'settlements/pr1_2025-03'), { status: 'approved' }));
    await assertFails(updateDoc(doc(finance, 'settlements/pr1_2025-03'), { status: 'draft' }));
    await assertSucceeds(updateDoc(doc(admin, 'settlements/pr1_2025-03'), { status: 'draft' }));
  });
  await t('السائق يقرأ كشفه هو فقط', async () => {
    await assertSucceeds(put(finance, 'tripSheets/e1_2025-03', { employeeId: 'e1', employeeUid: 't1', period: '2025-03', routes: [], days: {} }));
    await assertSucceeds(put(finance, 'tripSheets/e9_2025-03', { employeeId: 'e9', employeeUid: 'zz', period: '2025-03', routes: [], days: {} }));
    const br = (status, total = 100) => ({ months: ['2025-03'], rows: [], total, status });
    await assertSucceeds(put(finance, 'brooke/b1', br('draft'))); await assertFails(getDoc(doc(teacher, 'brooke/b1'))); await assertFails(put(teacher, 'brooke/b2', br('draft')));
    await assertSucceeds(put(finance, 'brooke/b1', br('paid'))); await assertFails(put(finance, 'brooke/b1', br('paid', 500))); await assertFails(deleteDoc(doc(finance, 'brooke/b1')));
    await assertSucceeds(put(finance, 'brooke/b1', br('draft'))); await assertSucceeds(deleteDoc(doc(finance, 'brooke/b1')));
    await assertSucceeds(getDoc(doc(teacher, 'tripSheets/e1_2025-03')));
    await assertFails(getDoc(doc(teacher, 'tripSheets/e9_2025-03')));
  });
  await t('المرفقات: صورة بحجم محدود، ولا يقرؤها المدرس', async () => {
    const a = { ownerCol: 'transactions', ownerId: 'x1', name: 'a.jpg', mime: 'image/jpeg', data: 'abc', size: 3 };
    await assertSucceeds(put(finance, 'attachments/a1', a));
    await assertFails(put(finance, 'attachments/a2', { ...a, mime: 'text/html' }));
    await assertFails(put(finance, 'attachments/a2', { ...a, data: 'x'.repeat(900001) }));
    await assertFails(getDoc(doc(teacher, 'attachments/a1')));
    // النقل إلى Google Drive: يُمسح المحتوى ويُكتب الرابط فقط
    await assertSucceeds(updateDoc(doc(finance, 'attachments/a1'), { cloud: 'done', data: '', url: 'https://drive.google.com/x', driveId: 'x' }));
    await assertFails(updateDoc(doc(finance, 'attachments/a1'), { data: 'other' }));
    await assertFails(updateDoc(doc(finance, 'attachments/a1'), { ownerId: 'z' }));
    // الموظف: مستندات مطالبته هو فقط
    await assertSucceeds(put(teacher, 'attachments/c1', { ...a, ownerCol: 'claims', scope: 'claims', createdBy: 't1' }));
    await assertSucceeds(getDoc(doc(teacher, 'attachments/c1')));
    await assertFails(put(teacher, 'attachments/c2', { ...a, createdBy: 't1' }));
    await assertFails(put(teacher, 'attachments/c3', { ...a, scope: 'claims', createdBy: 'x' }));
    await assertFails(updateDoc(doc(teacher, 'attachments/c1'), { data: '' }));
  });
  await t('سجل التعديلات إضافة فقط وباسم صاحبه', async () => {
    const l = { col: 'transactions', docId: 'x1', action: 'update', ...by };
    await assertSucceeds(put(finance, 'auditLog/l1', l));
    await assertFails(put(finance, 'auditLog/l2', { ...l, createdBy: 'a1' }));
    await assertFails(updateDoc(doc(admin, 'auditLog/l1'), { action: 'x' }));
    await assertFails(deleteDoc(doc(admin, 'auditLog/l1')));
  });
  await t('قوائم الاختيار يقرؤها المدرس ولا يعدلها', async () => {
    await assertSucceeds(put(finance, 'meta/financeLists', { claims: ['أ'] }));
    await assertSucceeds(getDoc(doc(teacher, 'meta/financeLists')));
    await assertFails(put(teacher, 'meta/financeLists', { claims: [] }));
  });
}

await t('الحساب الموقوف يفقد الوصول', async () => {
  await assertSucceeds(updateDoc(doc(admin, 'users/t1'), { active: false }));
  await assertFails(getDocs(collection(teacher, 'students')));
});
await t('المدير لا يحذف نفسه', () => assertFails(deleteDoc(doc(admin, 'users/a1'))));
await t('مجموعات غير معرفة مغلقة', () => assertFails(setDoc(doc(admin, 'other/x'), { a: 1 })));

console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup();
process.exit(fail ? 1 : 0);
