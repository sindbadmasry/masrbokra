/* =========================================================
   قراءة ملفات Excel القديمة: فك الملف، معرفة نوعه، وتحويله لصفوف تُراجع قبل الحفظ
   لا يصحح أي شيء بصمت: كل ما يُشك فيه يعود في warn
   ========================================================= */
import { norm, parseNum, missingReceiptNos } from './ledger.js';
import { round2, sum, monthRange } from '../finance.js';

/* ---------------- فك ملف xlsx ---------------- */
const text = new TextDecoder();
async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
/** الاسم ← دالة تقرأ الملف نصاً، أو بايتات مع raw */
export async function unzip(buffer) {
  const b = new Uint8Array(buffer), v = new DataView(b.buffer, b.byteOffset, b.length), files = new Map();
  let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('الملف ليس ملف Excel حديثاً (xlsx). افتحه واحفظه بصيغة xlsx ثم أعد المحاولة.');
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = text.decode(b.subarray(p + 46, p + 46 + n));
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    files.set(name, async (raw) => { const z = b.slice(start, start + size), x = method ? await inflate(z) : z; return raw ? x : text.decode(x); });
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return files;
}
export const unxml = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const runs = (s) => unxml([...s.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(''));
const attr = (s, k) => (s.match(new RegExp(`\\b${k}="([^"]*)"`)) || [])[1];
const colIndex = (ref) => [...ref.replace(/\d/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** → [{name, rows: [[قيمة...]]}] والصف الأول رقمه 1 يقابل rows[0] */
export async function readXlsx(buffer) {
  const files = await unzip(buffer), get = async (n) => files.has(n) ? files.get(n)() : '';
  const strings = [...(await get('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => runs(m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
  const rels = new Map([...(await get('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s[^>]*>/g)].map(([r]) => [attr(r, 'Id'), attr(r, 'Target').replace(/^\/?(xl\/)?/, 'xl/')]));
  const out = [];
  for (const [tag] of (await get('xl/workbook.xml')).matchAll(/<sheet\s[^>]*>/g)) {
    const src = await get(rels.get(attr(tag, 'r:id'))), rows = [];
    for (const m of src.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(m[1], 'r'), t = attr(m[1], 't'), body = m[2] || '', raw = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (!ref) continue;
      const value = t === 'inlineStr' ? runs(body) : raw === undefined ? null : t === 's' ? strings[+raw] : t === 'str' ? unxml(raw) : t === 'e' ? null : t === 'b' ? raw === '1' : Number(raw);
      if (value === null || value === '') continue;
      const r = +ref.replace(/\D/g, '') - 1;
      while (rows.length <= r) rows.push([]);
      rows[r][colIndex(ref)] = value;
    }
    out.push({ name: unxml(attr(tag, 'name') || ''), rows });
  }
  return out;
}

/* ---------------- أدوات القراءة ---------------- */
const MONTH_NAMES = [['يناير'], ['فبراير'], ['مارس'], ['ابريل'], ['مايو'], ['يونيه', 'يونيو'], ['يوليو', 'يوليه'], ['اغسطس'], ['سبتمبر'], ['اكتوبر'], ['نوفمبر'], ['ديسمبر']];
const monthNo = (v) => { const n = norm(v); return MONTH_NAMES.findIndex(l => l.includes(n)) + 1; };
const pad = (n) => String(n).padStart(2, '0');
const num = (v) => typeof v === 'number' ? v : parseNum(v);
const amt = (v) => { const n = num(v); return typeof n === 'number' && Number.isFinite(n) ? round2(n) : 0; };
const has = (v, re) => typeof v === 'string' && re.test(norm(v));
const isTotal = (v) => typeof v === 'string' && /^(ال)?اجم/.test(norm(v)); // «الاجمالي» و«الاجمـــــ»
const yearIn = (rows) => { for (const r of rows.slice(0, 8)) for (const v of r) { const m = typeof v === 'string' && norm(v).match(/\b(20\d\d)\b/); if (m) return m[1]; } return ''; };

/** تاريخ من خلية: رقم Excel أو نص. يعيد {date, warn} */
export function cellDate(v) {
  if (v === undefined || v === null || v === '') return { date: '', warn: 'بلا تاريخ' };
  if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 864e5)); return v > 20000 && v < 80000 ? { date: d.toISOString().slice(0, 10), warn: '' } : { date: '', warn: 'تاريخ غير مفهوم' }; }
  const m = norm(v).match(/^(\d{1,4})\s*[-/.\\]\s*(\d{1,2})\s*[-/.\\]\s*(\d{1,4})$/);
  if (!m) return { date: '', warn: `تاريخ غير مفهوم: ${v}` };
  let [, a, b, c] = m.map(Number);
  if (a > 1000) [a, c] = [c, a];
  if (c < 100) c += 2000;
  if (b > 12 && a <= 12) [a, b] = [b, a];
  const iso = `${c}-${pad(b)}-${pad(a)}`, d = new Date(iso + 'T12:00:00Z');
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === iso ? { date: iso, warn: '' } : { date: '', warn: `تاريخ غير صحيح: ${v}` };
}

/** أسماء البنود في الملفات القديمة ← بند في الدليل */
const ALIASES = [[/وجب/, 'i101'], [/نظاف/, 'i102'], [/امتحان/, 'i201'], [/ادوات.*امي|مكتبي.*امي/, 'i202'], [/كوادر|دورات|تدريب/, 'i203'], [/ادوات.*(فن|الوان)|رسم علي/, 'i212'], [/برنامج الفن|مدرب (فن|رسم)/, 'i211'], [/^النت|انترنت|فلاشه/, 'i222'], [/كمبيوتر/, 'i221'],
  [/لقاءات|يوم رياض/, 'i233'], [/ملعب|حجز/, 'i232'], [/مدرب (كره|رياض)/, 'i231'], [/ادوات رياض|^كره/, 'i234'], [/مدرب صح/, 'i241'], [/اسعاف|صحه/, 'i242'], [/حفل/, 'i301'], [/رحل/, 'i302'], [/معسكر/, 'i303'], [/انتقال|انتق/, 'i401'], [/محاسب/, 'i502'], [/مرتب/, 'i501'], [/ايجار/, 'i601'], [/كهرب|مياه/, 'i602'], [/صيان/, 'i603'], [/تامين/, 'i504'], [/مكتب/, 'i901']];
export function guessItem(label, items) {
  const n = norm(label), active = items.filter(i => i.kind !== 'income'), same = active.find(i => norm(i.name) === n);
  if (same) return same._id;
  const a = ALIASES.find(([re]) => re.test(n));
  return a && active.some(i => i._id === a[1]) ? a[1] : '';
}

/* ---------------- أنواع الملفات ---------------- */
function donations({ name, rows }) {
  const h = rows.findIndex((r, i) => i < 15 && r.some(c => has(c, /رقم الايصال/)) && r.some(c => has(c, /متبرع/)));
  if (h < 0) return null;
  const col = (re) => rows[h].findIndex(c => has(c, re)), c = { no: col(/رقم الايصال/), party: col(/متبرع/), amount: col(/مبلغ/), method: col(/نقد|شيك/), date: col(/تاريخ/) };
  const list = [], seen = new Map(), dated = [];
  rows.slice(h + 1).forEach((r, i) => {
    const no = r[c.no] === undefined ? '' : String(r[c.no]).trim(), party = String(r[c.party] ?? '').replace(/\s+/g, ' ').trim();
    if (!no || (!party && !r[c.amount])) return;
    const amount = amt(r[c.amount]), isVoid = /^لاغ|ملغ/.test(norm(party)), d = cellDate(r[c.date]), how = String(r[c.method] ?? '').trim(), digits = norm(how).replace(/\D/g, ''), warn = [];
    const row = { row: h + 2 + i, receiptNo: no, partyName: isVoid ? '' : party, amount, date: d.date, method: isVoid ? '' : digits.length > 3 ? 'شيك' : 'نقدي', chequeNo: digits.length > 3 ? digits : '', void: isVoid, warn, ok: true };
    if (!isVoid) {
      if (!amount) { warn.push('بلا مبلغ'); row.ok = false; }
      if (d.warn) warn.push(d.warn); else if (typeof r[c.date] === 'string') warn.push('التاريخ مكتوب كنص: راجع اليوم والشهر');
      if (!how) warn.push('طريقة الدفع غير مكتوبة');
    }
    if (seen.has(no)) { warn.push(`رقم الإيصال مكرر مع الصف ${seen.get(no)}`); row.ok = false; } else seen.set(no, row.row);
    if (row.date && !isVoid) dated.push(row);
    list.push(row);
  });
  if (!list.length) return null;
  // يوم وشهر معكوسان: التاريخ بعيد عن جيرانه، وعكسه قريب منهم
  const ms = (x) => +new Date(x);
  dated.forEach((row, i) => {
    const near = dated.slice(Math.max(0, i - 3), i + 4).filter(x => x !== row).map(x => ms(x.date)).sort((a, b) => a - b), mid = near[Math.floor(near.length / 2)];
    if (!mid || Math.abs(ms(row.date) - mid) < 75 * 864e5) return;
    const [y, m, d] = row.date.split('-'), swap = +d <= 12 && +d !== +m ? `${y}-${d}-${m}` : '';
    row.warn.push(swap && Math.abs(ms(swap) - mid) < 45 * 864e5 ? `غالباً اليوم والشهر معكوسان (${+m}/${+d}/${y})` : 'التاريخ بعيد عن الإيصالات المجاورة');
    if (swap) row.swap = swap;
  });
  const missing = missingReceiptNos(list.map(r => ({ book: 'cash', receiptNo: r.receiptNo })), 'cash');
  return { kind: 'donations', title: 'سجل التبرعات', sheet: name, rows: list, missing, total: sum(list.filter(r => !r.void), r => r.amount) };
}

function annual({ name, rows }) {
  const h = rows.findIndex((r, i) => i < 15 && r.filter(c => monthNo(c)).length >= 10);
  if (h < 0) return null;
  const cols = rows[h].map((c, i) => [monthNo(c), i]).filter(([m]) => m), out = [], notes = [];
  let total = null, admin = null, chequeRow = null, chequeNo = null;
  rows.slice(h + 1).forEach(r => {
    const label = String(r[0] ?? '').replace(/\s+/g, ' ').trim(), months = Array(12).fill(0);
    if (!label) return;
    cols.forEach(([m, i]) => { months[m - 1] = amt(r[i]); });
    const n = norm(label);
    if (/^رقم الشيك/.test(n)) chequeNo = cols.map(([m, i]) => [m, r[i]]);
    else if (/^الشيكات/.test(n)) chequeRow = months;
    else if (/اداري/.test(n)) admin = { months, pct: +(n.match(/%\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*%/) || []).slice(1).find(Boolean) || 0 };
    else if (isTotal(label)) total = total || months;
    else if (/^الصافي|^المبلغ|^مقابل/.test(n)) return;
    else if (!total && months.some(Boolean)) out.push({ label, months, total: sum(months) });
  });
  if (!out.length) return null;
  if (total) total.forEach((t, i) => { const s = sum(out, r => r.months[i]); if (Math.abs(s - t) > 0.01) notes.push(`${MONTH_NAMES[i][0]}: مجموع البنود ${s} والإجمالي المكتوب ${t}`); });
  const nos = new Map((chequeNo || []).map(([m, v]) => [m, v ? String(v).trim() : ''])), cheques = (chequeRow || []).map((a, i) => ({ month: i + 1, amount: a, chequeNo: nos.get(i + 1) || '' })).filter(c => c.amount > 0);
  cheques.forEach((c, i) => { if (c.chequeNo && cheques.findIndex(x => x.chequeNo === c.chequeNo) < i) notes.push(`رقم الشيك ${c.chequeNo} مكرر في ${MONTH_NAMES[c.month - 1][0]}`); });
  return { kind: 'annual', title: 'التسوية السنوية', sheet: name, year: yearIn(rows), rows: out, adminPct: admin ? admin.pct : 0, cheques, notes, total: sum(out, r => r.total) };
}

function budget({ name, rows }) {
  const h = rows.findIndex((r, i) => i < 15 && r.some(c => has(c, /^العدد/)) && r.some(c => has(c, /^السعر/)));
  if (h < 0) return null;
  const col = (re) => rows[h].findIndex(c => has(c, re)), q = col(/^العدد/), p = col(/^السعر/), a = col(/^المبلغ/), sections = [], notes = [];
  let cur = null, written = 0, adminPct = 0;
  for (const r of rows.slice(h + 1)) {
    const label = String(r[0] ?? '').replace(/\u0640/g, '').replace(/\s+/g, ' ').trim(), qty = amt(r[q]), price = amt(r[p]), amount = a >= 0 ? amt(r[a]) : 0, n = norm(label);
    if (/اداري/.test(n) && /%/.test(n)) { adminPct = +(n.match(/(\d+(?:\.\d+)?)\s*%|%\s*(\d+(?:\.\d+)?)/) || []).slice(1).find(Boolean) || 0; break; }
    if (isTotal(label)) { if (/موازن|ميزاني/.test(n)) written = amt(r[r.length - 1]); continue; }
    if (!qty && !price && !amount) { if (label) { cur = { title: label, rows: [] }; sections.push(cur); } continue; }
    if (!cur) { cur = { title: 'بنود', rows: [] }; sections.push(cur); }
    const row = { description: label || cur.title, qty: qty || 1, price: price || amount };
    if (amount && Math.abs(round2(row.qty * row.price) - amount) > 0.01) notes.push(`${row.description}: العدد × السعر = ${round2(row.qty * row.price)} والمكتوب ${amount}`);
    cur.rows.push(row);
  }
  const list = sections.filter(s => s.rows.length), total = sum(list.flatMap(s => s.rows), r => r.qty * r.price);
  if (!list.length) return null;
  if (written && Math.abs(written - total) > 0.01) notes.push(`مجموع السطور ${total} والإجمالي المكتوب ${written}`);
  return { kind: 'budget', title: 'الميزانية التقديرية', sheet: name, year: yearIn(rows), sections: list, adminPct, notes, total };
}

function settlement({ name, rows }) {
  const h = rows.findIndex((r, i) => i < 15 && has(r[0], /^البند/));
  if (h < 0) return null;
  const head = rows[h].map((c, i) => [String(c ?? '').replace(/\s+/g, ' ').trim(), i]).slice(1).filter(([c]) => c), sumCol = head.find(([c]) => isTotal(c));
  const cols = head.filter(([c]) => !isTotal(c)).map(([c, i]) => ({ label: /^المبلغ/.test(norm(c)) ? '' : c, i })), title = rows.slice(0, h).flat().find(c => has(c, /تسويه/)), notes = [], out = [];
  const period = title ? norm(title).split(' ').map(monthNo).find(Boolean) : 0;
  let adminPct = 0;
  for (const r of rows.slice(h + 1)) {
    const label = String(r[0] ?? '').replace(/\s+/g, ' ').trim(), n = norm(label);
    if (!label) continue;
    if (/اداري/.test(n)) { adminPct = +(n.match(/(\d+(?:\.\d+)?)\s*%|%\s*(\d+(?:\.\d+)?)/) || []).slice(1).find(Boolean) || 0; break; }
    if (isTotal(label)) continue;
    const cells = cols.map(c => amt(r[c.i]));
    if (sumCol && r[sumCol[1]] !== undefined && Math.abs(amt(r[sumCol[1]]) - sum(cells)) > 0.01) notes.push(`${label}: مجموع الجهات ${sum(cells)} والإجمالي المكتوب ${amt(r[sumCol[1]])}`);
    if (cells.some(Boolean)) out.push({ label, cells, total: sum(cells) });
  }
  if (!out.length) return null;
  const year = yearIn(rows);
  return { kind: 'settlement', title: 'تسوية شهرية', sheet: name, year, period: year && period ? `${year}-${pad(period)}` : '', columns: cols.map(c => c.label), rows: out, adminPct, notes, total: sum(out, r => r.total) };
}

/** كل الأوراق المفهومة في الملف */
export const detect = (sheets) => sheets.map(s => donations(s) || annual(s) || budget(s) || settlement(s)).filter(Boolean);

/** معرف ثابت: استيراد نفس الملف مرتين لا يكرر البيانات */
export const importTxId = (projectId, funderId, period, itemId) => `imp_${projectId}_${funderId}_${period}_${itemId}`;

/** حركات بلا نقدية: تدخل التسويات والتقارير ولا تغير رصيد أي حساب */
export function costOps(rows, { projectId, note }) {
  const m = new Map();
  rows.filter(r => r.amount).forEach(r => { const id = importTxId(projectId, r.funderId, r.period, r.itemId); m.set(id, { ...r, amount: round2((m.has(id) ? m.get(id).amount : 0) + r.amount) }); });
  return [...m].map(([id, r]) => ({ op: 'add', col: 'transactions', id, data: { date: monthRange(r.period).end, period: r.period, type: 'expense', category: r.itemName || 'مصروفات أخرى', amount: r.amount, party: '', method: '', description: note, lines: [{ projectId, itemId: r.itemId, funderId: r.funderId, amount: r.amount }], offsets: [], noCash: true, imported: true } }));
}
