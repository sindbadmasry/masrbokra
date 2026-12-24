/**
 * تسجيل حضور المدرسين بالموقع (بديل البصمة): حسابات بحتة بلا Firebase.
 * المسافة بنفس المعادلة التقريبية التي تتحقق بها قواعد الأمان على الخادم
 * (دقيقة لمسافات مئات الأمتار)، حتى لا يختلف قرار التطبيق عن قرار الخادم.
 */

export const M_PER_DEG = 111320;
export const DEFAULT_RADIUS = 150;
export const MIN_RADIUS = 30;
export const MAX_RADIUS = 2000;

export const STATUS_LABELS = { Approved: 'مسجل', Pending: 'بانتظار المدير', Rejected: 'مرفوض' };

export const cosLat = (lat) => Math.cos((Number(lat) * Math.PI) / 180);

/** المسافة بالمتر بين نقطتين {lat, lng} */
export function distanceMeters(a, b) {
  const dy = (a.lat - b.lat) * M_PER_DEG;
  const dx = (a.lng - b.lng) * M_PER_DEG * cosLat(b.lat);
  return Math.sqrt(dx * dx + dy * dy);
}

/** هل مكان العمل مضبوط بقيم صحيحة؟ */
export function validWorkplace(w) {
  return !!w && Number.isFinite(w.lat) && Number.isFinite(w.lng) && Math.abs(w.lat) <= 90 && Math.abs(w.lng) <= 180
    && Number.isFinite(w.radius) && w.radius >= MIN_RADIUS && w.radius <= MAX_RADIUS;
}

/** بيانات مكان العمل كما تُحفظ (مع cosLat الذي تحتاجه قواعد الأمان) */
export function workplaceData({ lat, lng, radius, name = '' }) {
  const w = { lat: +(+lat).toFixed(6), lng: +(+lng).toFixed(6), radius: Math.round(+radius || DEFAULT_RADIUS), name: String(name || '').trim() };
  w.cosLat = cosLat(w.lat);
  return w;
}

/** قرار الموقع: داخل نطاق العمل أم خارجه، والمسافة */
export function locate(pos, w) {
  if (!validWorkplace(w) || !pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) return { known: false, inside: false, distance: null };
  const distance = Math.round(distanceMeters(pos, w));
  // هامش متر واحد للتقريب حتى لا يرفض الخادم ما قبله التطبيق
  return { known: true, inside: distance <= w.radius - 1, distance };
}

/** قراءة إحداثيات من نص: "30.0444, 31.2357" أو رابط خرائط جوجل */
export function parseLatLng(text) {
  const s = String(text || '');
  const m = s.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/) || s.match(/[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)
    || s.match(/(-?\d{1,2}\.\d+)\s*[,،\s]\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export const checkinId = (uid, date) => `${uid}_${date}`;

export const mapLink = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;

/** وصف المسافة: «120 م» أو «2.4 كم» */
export function distanceText(m) {
  if (m == null || !Number.isFinite(m)) return 'غير معروف';
  return m < 1000 ? `${Math.round(m)} م` : `${(m / 1000).toFixed(1)} كم`;
}

/** أيام الحضور المعتمدة بالموقع لكل مستخدم: Map(uid → Set(dates)) */
export function approvedDatesByUser(checkins = [], start, end) {
  const out = new Map();
  checkins.forEach(c => {
    if (!c || c.status !== 'Approved' || !c.uid || !c.date) return;
    if ((start && c.date < start) || (end && c.date > end)) return;
    if (!out.has(c.uid)) out.set(c.uid, new Set());
    out.get(c.uid).add(c.date);
  });
  return out;
}

/** ترتيب السجلات: المعلق أولاً ثم الأحدث */
export function sortCheckins(list = []) {
  return [...list].sort((a, b) => (a.status !== 'Pending') - (b.status !== 'Pending')
    || String(b.date).localeCompare(String(a.date)) || String(b.time || '').localeCompare(String(a.time || '')));
}
