/**
 * سكربت مصر بكرة على Google: يحفظ المستندات في Drive ويرسل التسويات بالإيميل.
 * يُركَّب مرة واحدة من حساب جوجل الخاص بالجمعية (الخطوات في البرنامج: الإعدادات ← Google Drive والإيميل).
 * لا يقبل طلباً إلا من مستخدم مسجل في البرنامج ومعه صلاحية المالية: يتحقق من هويته لدى Firebase في كل مرة.
 */
var PROJECT = 'masrbokrafordevelopment';
var API_KEY = 'AIzaSyBGqVKZxgmx16oUEgmhqF8a0WIrKv-U04I'; // مفتاح Firebase العام للموقع، وليس سراً
var ROOT = 'مستندات مصر بكرة';
var ANYONE = true; // true: أي شخص معه الرابط يفتح المستند. false: الحسابات التي تشاركها معها فقط
var TAG = 'masrbokra:';

function doGet() { return out({ ok: true, name: 'masrbokra', version: 1 }); }

function doPost(e) {
  try {
    var r = JSON.parse(e.postData.contents), user = verify(r.token);
    if (r.action === 'ping') return out({ ok: true, version: 1, account: Session.getEffectiveUser().getEmail(), mailLeft: MailApp.getRemainingDailyQuota() });
    if (r.action === 'upload') return out(upload(r));
    if (r.action === 'read') return out(read(r.id));
    if (r.action === 'trash') { mine(r.id).setTrashed(true); return out({ ok: true }); }
    if (r.action === 'mail') return out(mail(r, user));
    throw new Error('طلب غير معروف');
  } catch (err) { return out({ ok: false, error: String(err.message || err) }); }
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** هوية المستخدم من Firebase، ثم صلاحيته من ملفه (يُقرأ بصلاحيته هو) */
function verify(token) {
  if (!token) throw new Error('سجّل الدخول أولاً');
  var res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('انتهت الجلسة. أعد تسجيل الدخول');
  var uid = JSON.parse(res.getContentText()).users[0].localId, base = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/', opt = { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
  var get = function (path) { var x = UrlFetchApp.fetch(base + path, opt); return x.getResponseCode() === 200 ? JSON.parse(x.getContentText()).fields || {} : null; };
  var u = get('users/' + encodeURIComponent(uid));
  if (u && u.aliasOf) u = get('users/' + encodeURIComponent(u.aliasOf.stringValue)); // حساب دخول بديل بعد تغيير كلمة المرور
  if (u && u.loginUid && u.loginUid.stringValue !== uid) u = null; // حساب دخول قديم أُلغي
  var yes = function (f) { return !!(u && u[f] && u[f].booleanValue === true); };
  if (!u || (u.active && u.active.booleanValue === false) || !((u.role && u.role.stringValue === 'Admin') || yes('canManageFinance'))) throw new Error('ليس لديك صلاحية');
  return { uid: uid, name: (u.name && u.name.stringValue) || '' };
}

function folder(path) {
  var it = DriveApp.getFoldersByName(ROOT), f = it.hasNext() ? it.next() : DriveApp.createFolder(ROOT);
  (path || []).slice(0, 4).forEach(function (n) { n = String(n).replace(/[\/\\]/g, '-').slice(0, 80); if (!n) return; var k = f.getFoldersByName(n); f = k.hasNext() ? k.next() : f.createFolder(n); });
  return f;
}

function upload(r) {
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    if (['application/pdf', 'image/jpeg', 'image/png'].indexOf(r.mime) < 0) throw new Error('نوع ملف غير مسموح');
    var bytes = Utilities.base64Decode(r.data), dir = folder(r.path), name = String(r.name || 'مستند').slice(0, 150), same = dir.getFilesByName(name), f = null;
    // إعادة رفع نفس المستند بعد انقطاع لا تنشئ نسخة ثانية
    while (same.hasNext()) { var x = same.next(); if (x.getDescription() === TAG + r.id) f = x; }
    if (!f) { f = dir.createFile(Utilities.newBlob(bytes, r.mime, name)); f.setDescription(TAG + r.id); }
    if (ANYONE) f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return { ok: true, id: f.getId(), url: 'https://drive.google.com/file/d/' + f.getId() + '/view', size: f.getSize() };
  } finally { lock.releaseLock(); }
}

/** ملفات هذا السكربت فقط، لا أي ملف آخر في الحساب */
function mine(id) { var f = DriveApp.getFileById(id); if (String(f.getDescription() || '').indexOf(TAG) !== 0) throw new Error('ملف غير تابع للبرنامج'); return f; }
function read(id) { var b = mine(id).getBlob(); return { ok: true, name: b.getName(), mime: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) }; }

function mail(r, user) {
  var ok = function (a) { return (a || []).map(function (x) { x = String(x).trim(); if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(x)) throw new Error('إيميل غير صحيح: ' + x); return x; }); };
  var to = ok(r.to), cc = ok(r.cc), files = (r.files || []).map(function (f) { return f.id ? mine(f.id).getBlob() : Utilities.newBlob(Utilities.base64Decode(f.data), f.mime, f.name); });
  if (!to.length) throw new Error('اختر مستلماً واحداً على الأقل');
  if (MailApp.getRemainingDailyQuota() < to.length + cc.length) throw new Error('انتهى حد الإرسال اليومي لحساب جوجل. حاول غداً');
  if (files.reduce(function (n, b) { return n + b.getBytes().length; }, 0) > 24 * 1024 * 1024) throw new Error('المرفقات أكبر من 24 ميجا');
  var o = { to: to.join(','), subject: String(r.subject || '').slice(0, 240), body: String(r.body || ''), attachments: files, name: 'جمعية مصر بكرة للتنمية' };
  if (cc.length) o.cc = cc.join(',');
  MailApp.sendEmail(o);
  return { ok: true, sent: to.length + cc.length, by: user.name, left: MailApp.getRemainingDailyQuota() };
}
