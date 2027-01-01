/* =========================================================
   النسخة المعدّلة من التقرير الفني (دوال خالصة بدون DOM، مغطاة بالاختبارات)
   تأخذ تحليل التقرير A ونسباً جديدة، وتعيد تحليلاً جديداً متسق الأرقام:
   المستفيدون، مرات الحضور، الرسوم، المقارنة، البرامج، والنصوص المبنية عليها.
   - لا تغيّر A الأصلي ولا أي سجل حضور أو أداء.
   - جداول الأشخاص بالاسم (لوحة الشرف، المتابعة، الكوادر، الفريق) تبقى فعلية دائماً.
   - كل نسخة تحمل changes: النسبة قبل وبعد، لتظهر في تنبيه أول التقرير.
   ========================================================= */
import { pct, compare, trendSeries, weekdayProfile, withinTrend, COMMITMENT } from './reportlogic.js';

const round1 = (n) => Math.round(n * 10) / 10;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const exact = (part, whole) => whole ? round1(part / whole * 100) : 0;

/** توزيع total على القيم بنفس تناسبها، بأعداد صحيحة مجموعها total ولا يتجاوز أي منها حده */
export function spread(values, total, caps = values.map(() => Infinity)) {
  const sum = values.reduce((a, b) => a + b, 0), out = values.map(() => 0);
  total = Math.min(total, caps.reduce((a, b) => a + b, 0));
  if (!sum || total <= 0) return out;
  const want = values.map(v => v * total / sum);
  want.forEach((w, i) => { out[i] = Math.min(caps[i], Math.floor(w)); });
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = want.map((w, i) => [w - Math.floor(w), values[i], i]).sort((a, b) => b[0] - a[0] || b[1] - a[1]).map(x => x[2]);
  while (left > 0) {
    let moved = false;
    for (const i of order) { if (left > 0 && values[i] > 0 && out[i] < caps[i]) { out[i]++; left--; moved = true; } }
    if (!moved) break;
  }
  return out;
}

const attended = (A) => A.kpis.registered - A.absentRegistered.length;

/** النسب التي يمكن تعديلها في هذا التقرير، ومعادلة كل منها */
export function adjustableRates(A) {
  const k = A.kpis, out = [];
  if (k.beneficiaries && k.workingDays) {
    if (A.program) {
      if (A.org.beneficiaries) out.push({ key: 'reach', label: 'نسبة مستفيدي البرنامج من الجمعية', value: exact(k.beneficiaries, A.org.beneficiaries), help: `مستفيدو البرنامج (${k.beneficiaries}) ÷ مستفيدي الجمعية (${A.org.beneficiaries}، ثابت)` });
    } else if (k.registered && attended(A)) out.push({ key: 'reach', label: 'نسبة الوصول', value: exact(attended(A), k.registered), help: `الطلاب الحاضرون (${attended(A)}) ÷ المسجلين (${k.registered}، ثابت)` });
    out.push({ key: 'attend', label: 'نسبة انتظام الحضور', value: exact(k.attendances, k.beneficiaries * k.workingDays), help: `مرات الحضور (${k.attendances}) ÷ (المستفيدون × ${k.workingDays} يوم)` });
  }
  if (A.curriculum.defined) out.push({ key: 'coverage', label: 'نسبة تنفيذ المنهج', value: exact(A.curriculum.done, A.curriculum.defined), help: `الأنشطة المنفذة (${A.curriculum.done}) ÷ المعرّفة (${A.curriculum.defined}، ثابت)` });
  return out;
}

/** rates: { reach?, attend?, coverage? } بالنسبة المئوية. يعيد تحليلاً جديداً مع changes */
export function adjustReport(A, rates) {
  const asked = adjustableRates(A).filter(r => rates[r.key] !== undefined && rates[r.key] !== '' && Number(rates[r.key]) !== r.value);
  for (const r of asked) { const n = Number(rates[r.key]); if (!(n > 0 && n <= 100)) throw new Error(`${r.label}: اكتب نسبة أكبر من صفر وحتى 100`); }
  if (!asked.length) throw new Error('لم تتغير أي نسبة');
  const want = (key) => { const r = asked.find(x => x.key === key); return r ? Number(rates[key]) : null; };
  const reach = want('reach'), attend = want('attend'), coverage = want('coverage');
  const k0 = A.kpis, k = { ...k0 }, N = { ...A, kpis: k };

  if (reach !== null || attend !== null) {
    const W = k0.workingDays;
    if (reach !== null) {
      if (A.program) k.beneficiaries = Math.max(1, Math.round(A.org.beneficiaries * reach / 100));
      else {
        const came = Math.max(1, Math.round(k0.registered * reach / 100));
        k.beneficiaries = k0.beneficiaries - attended(A) + came;
        N.absentRegistered = new Array(k0.registered - came).fill(null);
        k.reach = pct(came, k0.registered);
      }
    }
    const ratio = attend !== null ? attend / 100 : k0.attendances / (k0.beneficiaries * W);
    // كل مستفيد حضر يوماً على الأقل
    k.attendances = clamp(Math.round(ratio * k.beneficiaries * W), k.beneficiaries, k.beneficiaries * W);
    const daily = spread(A.perDay.map(d => d.count), k.attendances, A.perDay.map(() => k.beneficiaries));
    N.perDay = A.perDay.map((d, i) => ({ ...d, count: daily[i] }));
    k.avgDaily = round1(k.attendances / W);
    k.avgDays = round1(k.attendances / k.beneficiaries);
    N.trend = trendSeries(N.perDay);
    N.weekdays = weekdayProfile(N.perDay);
    N.within = withinTrend(N.perDay);

    // مستويات الانتظام: أيام كل طالب بنفس نسبة التغيير، أعداداً فقط بلا أسماء
    const all = [...A.segments.regular, ...A.segments.moderate, ...A.segments.irregular], f = (k.attendances / k.beneficiaries) / (k0.attendances / k0.beneficiaries);
    const level = all.map(s => Math.min(1, (s.days || 0) * f / W)), n = (t) => level.filter(t).length;
    const seg = spread([n(r => r >= COMMITMENT.regular), n(r => r >= COMMITMENT.moderate && r < COMMITMENT.regular), n(r => r < COMMITMENT.moderate)], k.beneficiaries);
    N.segments = { regular: new Array(seg[0]).fill(null), moderate: new Array(seg[1]).fill(null), irregular: new Array(seg[2]).fill(null) };
    const shifts = spread(A.shifts.map(s => s.count), k.beneficiaries);
    N.shifts = A.shifts.map((s, i) => ({ ...s, count: shifts[i], share: pct(shifts[i], k.beneficiaries) }));

    const fb = k.beneficiaries / k0.beneficiaries;
    N.programs = A.programs.map(p => ({ ...p, beneficiaries: p.beneficiaries ? clamp(Math.round(p.beneficiaries * fb), 1, k.beneficiaries) : 0 }));
    if (A.share) N.share = { ...A.share, beneficiaries: pct(k.beneficiaries, A.org.beneficiaries) };
    const c = A.comparison;
    if (c) {
      const prev = c.beneficiaries.prev, retained = clamp(Math.round(c.retained * fb), 0, Math.min(prev, k.beneficiaries));
      N.comparison = { ...c, beneficiaries: compare(k.beneficiaries, prev), attendances: compare(k.attendances, c.attendances.prev), avgDaily: compare(k.avgDaily, c.avgDaily.prev), retained, retention: pct(retained, prev), newcomers: k.beneficiaries - retained, lost: prev - retained };
    }
  }

  if (coverage !== null) {
    const cu = A.curriculum, done = clamp(Math.round(cu.defined * coverage / 100), 0, cu.defined);
    N.curriculum = { ...cu, done, coverage: pct(done, cu.defined) };
    if (A.program) {
      const left = cu.defined - done;
      N.remaining = [...A.remaining.slice(0, left), ...new Array(Math.max(0, left - A.remaining.length)).fill({ keyword: '' })];
    }
    const base = N.programs || [], defined = base.map(p => p.defined || 0);
    const part = spread(base.map(p => p.defined ? (p.done || 0) + 0.01 : 0), done, defined);
    N.programs = base.map((p, i) => p.defined ? { ...p, done: part[i], coverage: Math.min(100, pct(part[i], p.defined)) } : p);
  }

  const after = adjustableRates(N);
  N.changes = asked.map(r => ({ key: r.key, label: r.label, from: r.value, to: after.find(x => x.key === r.key).value }));
  // مثلاً: انتظام أقل من يوم واحد لكل مستفيد. لا تُحفظ نسخة «معدّلة» بلا تغيير
  const stuck = N.changes.find(c => c.from === c.to);
  if (stuck) throw new Error(`${stuck.label}: هذه النسبة غير ممكنة بأعداد هذا التقرير (أقرب قيمة ممكنة ${stuck.to}%)`);
  N.changedKeys = N.changes.map(c => c.key);
  return N;
}

/** الأرقام الرئيسية قبل وبعد، للمعاينة وللتنبيه */
export function adjustPreview(A, N) {
  const rows = [['المستفيدون', A.kpis.beneficiaries, N.kpis.beneficiaries], ['إجمالي مرات الحضور', A.kpis.attendances, N.kpis.attendances], ['متوسط الحضور اليومي', A.kpis.avgDaily, N.kpis.avgDaily], ['منتظمون', A.segments.regular.length, N.segments.regular.length], ['الأنشطة المنفذة من المنهج', A.curriculum.done, N.curriculum.done]];
  return rows.filter(([, a, b]) => a !== b).map(([label, from, to]) => ({ label, from, to }));
}
