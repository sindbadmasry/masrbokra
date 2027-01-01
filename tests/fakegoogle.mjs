// تشغيل سكربت جوجل الحقيقي (cloud/Code.gs) على Drive وMail وهميين في الذاكرة، للاختبارات فقط
import fs from 'fs'; import vm from 'vm';
export function fakeGoogle({ users }) {
  const files = new Map(), mails = []; let n = 0, quota = 100;
  const list = (a) => ({ i: 0, hasNext() { return this.i < a.length; }, next() { return a[this.i++]; } });
  const blob = (bytes, mime, name) => ({ getBytes: () => bytes, getContentType: () => mime, getName: () => name });
  const dir = (name) => { const kids = [], own = []; return { name, kids, own, getFoldersByName: (x) => list(kids.filter(k => k.name === x)), createFolder(x) { const d = dir(x); kids.push(d); return d; }, getFilesByName: (x) => list(own.filter(f => f.name === x && !f.trashed)), createFile(b) { const f = { id: `file${++n}`, name: b.getName(), desc: '', shared: '', trashed: false, getId() { return this.id; }, getSize: () => b.getBytes().length, getDescription() { return this.desc; }, setDescription(d) { this.desc = d; }, setSharing(a, p) { this.shared = a + p; }, setTrashed(t) { this.trashed = t; }, getBlob: () => b }; own.push(f); files.set(f.id, f); return f; } }; };
  const root = dir('root');
  const ctx = vm.createContext({
    DriveApp: { Access: { ANYONE_WITH_LINK: 'any:' }, Permission: { VIEW: 'view' }, getFoldersByName: root.getFoldersByName, createFolder: (x) => root.createFolder(x), getFileById: (id) => { if (!files.has(id)) throw new Error('not found'); return files.get(id); } },
    Utilities: { base64Decode: (s) => Buffer.from(s, 'base64'), base64Encode: (b) => Buffer.from(b).toString('base64'), newBlob: blob }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'org@example.org' }) }, MailApp: { getRemainingDailyQuota: () => quota, sendEmail: (o) => { mails.push(o); quota -= 1; } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    UrlFetchApp: { fetch: (url, o) => { const res = (c, b) => ({ getResponseCode: () => c, getContentText: () => JSON.stringify(b) }); if (/accounts:lookup/.test(url)) { const uid = users.uidOf(JSON.parse(o.payload).idToken); return uid ? res(200, { users: [{ localId: uid }] }) : res(400, {}); } const d = users.doc(decodeURIComponent(url.split('/users/')[1])); return d ? res(200, { fields: d }) : res(404, {}); } }
  });
  vm.runInContext(fs.readFileSync(new URL('../cloud/Code.gs', import.meta.url), 'utf8'), ctx);
  return { files, mails, root, post: (body) => JSON.parse(ctx.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).t) };
}
