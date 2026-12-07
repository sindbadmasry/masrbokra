# تعديلات مطلوبة في Google Apps Script

الواجهة الجديدة **تعمل مع الخادم الحالي كما هو** بدون أي كسر. لكن بعض التحسينات (خاصة الأمان) لا تكتمل إلا بتعديل كود السكربت، لأن الكود غير موجود في هذا المستودع.

---

## 1) الأمان: رمز الجلسة (Token) — الأهم

### المشكلة
الواجهة كانت ترسل الدور بنفسها (`role: 'Admin'` / `adminRole: 'Admin'`). أي شخص يعرف رابط السكربت يستطيع إرسال طلب يدّعي فيه أنه مدير ويعتمد إجازات أو يعدّل بيانات.

### ما فعلته الواجهة
- كل طلب يرسل الآن `token` و `authUser` بجانب البيانات المعتادة.
- إذا رد الخادم بـ `{status:'error', code:'AUTH'}` يتم تسجيل الخروج تلقائياً.
- رسائل الخطأ من الخادم (`status:'error'` + `message`) تظهر للمستخدم بدلاً من "تم بنجاح".

### المطلوب في السكربت
أضف الدوال التالية (رمز موقّع بـ HMAC، لا يحتاج شيت إضافي):

```js
const TOKEN_DAYS = 30;
const ADMIN_ONLY_ACTIONS = ['manageLeave', 'addManualLeave'];
const REPORT_USERS = ['mohamed', 'sohaila', 'admin']; // من يرى تقرير الإدارة

function getSecret_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('TOKEN_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('TOKEN_SECRET', s); }
  return s;
}

function sign_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, getSecret_()));
}

function createToken_(user) {
  const payload = Utilities.base64EncodeWebSafe(JSON.stringify({
    u: user.username, n: user.name, r: user.role, exp: Date.now() + TOKEN_DAYS * 864e5
  }));
  return payload + '.' + sign_(payload);
}

function verifyToken_(token) {
  if (!token || token.indexOf('.') < 0) return null;
  const [payload, sig] = token.split('.');
  if (sign_(payload) !== sig) return null;
  const data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(payload)).getDataAsString());
  return data.exp > Date.now() ? data : null;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
```

وفي بداية `doPost`:

```js
function doPost(e) {
  const req = JSON.parse(e.postData.contents);

  if (req.action === 'login') {
    // ... كود التحقق الحالي من اسم المستخدم وكلمة المرور ...
    // عند النجاح أضف:
    user.token = createToken_(user);
    user.canViewReport = REPORT_USERS.indexOf(String(user.username).toLowerCase()) >= 0;
    return json_({ status: 'success', user: user });
  }

  const session = verifyToken_(req.token);
  if (!session) return json_({ status: 'error', code: 'AUTH', message: 'انتهت الجلسة، سجّل الدخول مرة أخرى' });

  // تجاهل أي هوية أو دور قادم من المتصفح واعتمد على الرمز فقط
  req.username = session.u;
  req.name = session.n;
  req.role = session.r;
  req.adminRole = session.r;
  if (req.action === 'requestLeave' || req.action === 'submitPerformance') req.teacherName = session.n;

  if (ADMIN_ONLY_ACTIONS.indexOf(req.action) >= 0 && session.r !== 'Admin') {
    return json_({ status: 'error', code: 'FORBIDDEN', message: 'غير مصرح لك بهذه العملية' });
  }

  // ... باقي الكود الحالي كما هو ...
}
```

> بعد النشر، المستخدمون المسجلون حالياً (بدون token) سيُطلب منهم تسجيل الدخول مرة واحدة فقط.

### كلمات المرور
إن كانت كلمات المرور مخزنة كنص صريح في الشيت، يُنصح بتخزين `SHA-256(password + salt)` بدلاً منها:
```js
function hash_(text) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text + getSecret_()));
}
```

---

## 2) حقول اختيارية تستفيد منها الواجهة الجديدة

كلها **اختيارية**؛ إن لم تُرسل تعمل الواجهة بالطريقة القديمة.

| الحقل | أين | الفائدة |
|---|---|---|
| `user.canViewReport` | رد `login` | صلاحية "تقرير الإدارة" من الخادم بدلاً من قائمة ثابتة في الواجهة |
| `user.token` | رد `login` | انظر البند 1 |
| `student.isCadre` (true/false) أو `student.type` | `students` و `allStudents` | تحديد الكوادر بدقة بدلاً من البحث عن كلمة "كادر" في الاسم |
| `student.parentPhone` أو `phone` | `students` و `allStudents` | أزرار اتصال وواتساب في "المتابعة" وملف الطالب |
| `student.guardianName` | نفسه | اسم ولي الأمر في ملف الطالب |
| `student.lastDate` | نفسه | "آخر حضور" في ملف الطالب |
| `student.dates` (مصفوفة تواريخ) | `students` | عرض تواريخ الحضور في ملف الطالب |
| `student.photo` / `teacher.photo` / `teacher.username` | نفسه | رابط صورة بديل عن مجلد `images/` |
| `pendingLeavesCount` | `getDashboard` | يُفضّل أن يحسب **كل** الطلبات المعلقة وليس فقط داخل الفترة المختارة |

ويُفضّل إضافة عمود "التصنيف" (طالب/كادر) وعمود "هاتف ولي الأمر" في شيت الطلاب.

---

## 3) صور الطلاب (الخصوصية)

صور الطلاب في مجلد `images/` منشورة للعامة عبر GitHub Pages، وأي شخص يمكنه فتحها بمعرفة الكود. الخيارات:

1. **الأبسط:** تحويل المستودع إلى خاص (GitHub Pages للمستودعات الخاصة يحتاج اشتراكاً مدفوعاً)، أو نقل الاستضافة إلى خدمة تدعم الحماية.
2. **عبر الخادم:** رفع الصور إلى مجلد Google Drive خاص، ويرسل السكربت الصورة كـ `data:image/jpeg;base64,...` في الحقل `photo` فقط للمستخدم المسجّل (الواجهة تدعم هذا الحقل بالفعل).

> ملاحظة: حذف الصور من المستودع لا يحذفها من سجل git السابق.

---

## 4) الإشعارات

- **المتوفر الآن:** إشعار للمدير عند زيادة طلبات الإجازة، وللمدرس عند الرد على طلبه، وذلك عند فتح التطبيق أو الرجوع إليه (يتم التحديث تلقائياً إذا مرت 5 دقائق).
- **إشعارات فورية والتطبيق مغلق (Web Push):** تحتاج خادم إرسال مثل Firebase Cloud Messaging لأن Apps Script لا يدعم توقيع VAPID. ملف `sw.js` جاهز لاستقبالها (حدث `push`).

---

## 5) مسح QR

كارت الطالب المطبوع يحتوي QR بقيمة **كود الطالب فقط** (مثال: `50`). القارئ يقبل أيضاً الصيغة `MB:50`. لا يحتاج أي تعديل في الخادم.
