/* =========================================================
   أدوات مشتركة لنماذج المستندات (بدون DOM): هوية الجمعية،
   ألوان المستندات، التواريخ والأرقام
   ========================================================= */

export const ORG = {
  org: 'جمعية مصر بكرة للتنمية',
  reg: 'المشهرة برقم 5198 لسنة 2013',
  ministry: 'وزارة التضامن الاجتماعي',
  en: 'Masr Bokra for Development'
};

/** ألوان هوية المستندات (مأخوذة من شعار الجمعية) */
export const BRAND = { maroon: '7A1F1F', navy: '1E3A5F', navyTint: 'E8EEF6', zebra: 'F7F9FC', sub: 'EEF2F7', grand: 'DCE4EF', border: '94A3B8' };

/**
 * ألوان المستند التي يختارها المستخدم (رأس الجدول، العناوين، الإجماليات).
 * accent: لون اسم الجمعية في الترويسة
 */
export const THEMES = {
  navy: { name: 'كحلي', primary: '1E3A5F', tint: 'E8EEF6', zebra: 'F7F9FC', sub: 'EEF2F7', grand: 'DCE4EF', accent: '7A1F1F', box: 'F3F6FA' },
  maroon: { name: 'عنابي', primary: '7A1F1F', tint: 'F6E9E9', zebra: 'FCF8F8', sub: 'F3E7E7', grand: 'EAD3D3', accent: '7A1F1F', box: 'FAF4F4' },
  green: { name: 'أخضر', primary: '1F5E3B', tint: 'E5F1E9', zebra: 'F6FAF7', sub: 'E9F3EC', grand: 'D2E7D9', accent: '7A1F1F', box: 'F3F8F4' },
  gray: { name: 'رمادي (أبيض وأسود)', primary: '333333', tint: 'EEEEEE', zebra: 'F7F7F7', sub: 'EEEEEE', grand: 'DDDDDD', accent: '222222', box: 'F4F4F4' }
};

/** حجم الخط في المستند المطبوع وملف Word */
export const FONT_SCALES = { sm: 0.9, md: 1, lg: 1.12 };

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const isISO = (iso) => !!iso && /^\d{4}-\d{2}-\d{2}$/.test(iso);

/** "2026-06-01" ← "الاثنين 1-6-2026" */
export function dayDate(iso) {
  if (!isISO(iso)) return iso || '';
  const [y, m, d] = iso.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAYS[wd]} ${d}-${m}-${y}`;
}
export function shortDate(iso) {
  if (!isISO(iso)) return iso || '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}/${m}/${y}`;
}
/** "2026-12-23" ← "23 ديسمبر 2026" */
export function longDate(iso) {
  if (!isISO(iso)) return iso || '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
export function timeText(t) {
  if (!t || !/^\d{2}:\d{2}/.test(t)) return t || '';
  let [h, m] = t.split(':').map(Number);
  const pm = h >= 12;
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${pm ? 'مساءً' : 'صباحاً'}`;
}

export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const num = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(String(v).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,٬\s]/g, '').replace('٫', '.'));
  return Number.isFinite(n) ? n : 0;
};
export const blankRows = (n) => Array.from({ length: n }, () => ({}));
const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const moneyStr = (v) => `${nf2.format(r2(v))} ج.م`;
export const nextYear = (today) => Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 10 ? 1 : 0);

/** صف فارغ: لا توجد فيه أي قيمة مُدخلة */
export function isBlankRow(row) {
  return !row || !Object.values(row).some(v => Array.isArray(v) ? v.length : typeof v === 'boolean' ? v : String(v ?? '').trim() !== '');
}

/** عدد الصفوف المكتوبة في جدول */
export const rowsCount = (d, key = 'main') => (((d.tables || {})[key] || {}).sections || []).reduce((s, x) => s + (x.rows || []).filter(r => !isBlankRow(r)).length, 0);

/** نسخة عميقة لبيانات JSON */
export const clone = (o) => JSON.parse(JSON.stringify(o));
