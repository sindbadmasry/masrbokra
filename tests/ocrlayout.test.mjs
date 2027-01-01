// تقسيم الجدول قبل القراءة، واتجاه الصفحة، وترتيب الخانات (صور مولدة): npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitPage, isSideways, slopeOf } from '../js/ocrlayout.js';
import { fixDate } from '../js/digits.js';
import { joinRows } from '../js/ocr.js';

/** صفحة عليها «كلمات» من مربعات، وجدول 3 أعمدة × صفين خطوطه مقوسة كورقة مثنية */
function page({ table = true, gap = false, words = 3 } = {}) {
  const W = 1200, H = 900, d = new Uint8Array(W * H).fill(255), bend = (x) => Math.round(18 * Math.sin(x / W * Math.PI)), dot = (x, y, v = 0) => { if (x >= 0 && y >= 0 && x < W && y < H) d[y * W + x] = v; };
  const box = (x, y, w, h) => { for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) dot(x + a, y + b + bend(x + a)); };
  const word = (x, y) => { for (let k = 0; k < 5; k++) { box(x + k * 16, y, 4, 20); box(x + k * 16, y + 16, 13, 4); } };
  for (let x = 400; x < 800; x += 100) word(x, 60);
  if (table) { for (const y of [200, 420, 760]) box(100, y, 1003, 3); for (const x of [100, 400, 800, 1100]) { box(x, 200, 3, 560); if (gap && x === 400) for (let y = 500; y < 506; y++) for (let a = -2; a < 6; a++) dot(x + a, y + bend(x), 255); } }
  for (const x of [150, 480, 880]) for (const y of [240, 460]) for (let n = 0; n < words; n++) for (const dx of [0, 92]) word(x + dx + n * 7, y + n * 45); // السطور غير متحاذية كالكلام
  return { data: d, width: W, height: H };
}
const turned = (g) => { const d = new Uint8Array(g.data.length); for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) d[x * g.height + g.height - 1 - y] = g.data[y * g.width + x]; return { data: d, width: g.height, height: g.width }; };

test('الجدول يُقسم خانات من اليمين لليسار رغم انحناء خطوطه', () => {
  const z = splitPage(page()), cells = z.filter(c => c.cell); assert.equal(cells.length, 6); assert.equal(z[0].cell, false, 'العنوان قبل الجدول');
  assert.ok(cells[0].x > cells[1].x && cells[1].x > cells[2].x && cells[3].y > cells[0].y); assert.deepEqual(cells.map(c => c.row - cells[0].row), [0, 0, 0, 1, 1, 1]); cells.forEach(c => assert.equal(c.rows.length, 3, 'ثلاثة سطور'));
});
test('انقطاع صغير في خط الجدول لا يدمج خانتين', () => { assert.equal(splitPage(page({ gap: true })).filter(c => c.cell).length, 6); });
test('صورة الخانة بلا خطوط الجدول، وفيها كتابتها', () => {
  for (const c of splitPage(page()).filter(c => c.cell)) { for (let y = 0; y < c.height; y++) { let run = 0, most = 0; for (let x = 0; x < c.width; x++) { run = c.data[y * c.width + x] < 128 ? run + 1 : 0; most = Math.max(most, run); } assert.ok(most < 120, `خط بطول ${most}`); } assert.ok(c.data.reduce((n, v) => n + (v < 128), 0) > 1500); }
});
test('صفحة بلا جدول تُقرأ كما هي', () => { assert.equal(splitPage(page({ table: false })), null); assert.equal(splitPage({ data: new Uint8Array(40000).fill(255), width: 200, height: 200 }), null); });
test('الورقة المصورة بالجنب تُعرف', () => { const a = page({ words: 4 }), b = page({ table: false, words: 4 }); for (const g of [a, b]) { assert.equal(isSideways(g), false); assert.equal(isSideways(turned(g)), true); } });
test('ميل السطور', () => { const pts = []; for (const y of [20, 60, 100]) for (let x = 0; x < 300; x += 2) pts.push([x, Math.round(y + x * 0.1)]); assert.ok(Math.abs(slopeOf(pts) - 0.1) < 0.01); });
test('التاريخ: الشرطة والواحد والقرن', () => {
  for (const [a, b] of [['٢٠٢٤١١٠/٢٢', '٢٠٢٤/١٠/٢٢'], ['٢١٢٤/١٠/٢٠', '٢٠٢٤/١٠/٢٠'], ['١٥/٠٣/٢٠٢٥', '١٥/٠٣/٢٠٢٥'], ['١٢٣٤٥٦٧٨٩٠', '١٢٣٤٥٦٧٨٩٠'], ['٢٠٢٤/١٩/٢٢', '٢٠٢٤/١٩/٢٢'], ['٥٠٠', '٥٠٠']]) assert.equal(fixDate(a), b);
});
test('صف الجدول في سطر، والخانة غير المقروءة تحفظ مكانها', () => {
  assert.equal(joinRows([{ text: 'عنوان', row: 0 }, { text: 'الصنف', row: 1 }, { text: 'السعر', row: 1 }, { text: '؟', row: 2 }, { text: '٥٠', row: 2 }]), 'عنوان\n\nالصنف | السعر\n؟ | ٥٠');
  assert.equal(joinRows([{ text: 'أ\nب', row: 0 }, { text: '؟', row: 0 }, { text: 'ج', row: 0 }]), 'أ\nب\n\nج');
});
