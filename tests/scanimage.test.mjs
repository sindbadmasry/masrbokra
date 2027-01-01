// معالجة صور المستندات (صور مولدة): npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPaper, flatten, applyFilter } from '../js/scanimage.js';
import { photo } from './fakephoto.mjs';

test('حواف الورقة تُحدد بدقة', () => {
  const { img, quad } = photo(), q = detectPaper(img);
  assert.ok(q); q.forEach((p, i) => assert.ok(Math.hypot(p[0] - quad[i][0], p[1] - quad[i][1]) < 0.02, `${i}: ${p} / ${quad[i]}`));
});
test('الحواف مع ظل قوي، وعلى مكتب فاتح', () => {
  for (const args of [[undefined, undefined, undefined, [150, 105, 70], 0.55], [undefined, undefined, undefined, [200, 200, 205], 0], [undefined, undefined, undefined, [60, 90, 70], 0.4]]) {
    const { img, quad } = photo(...args), q = detectPaper(img); assert.ok(q, String(args)); q.forEach((p, i) => assert.ok(Math.hypot(p[0] - quad[i][0], p[1] - quad[i][1]) < 0.03, `${args}: ${p} / ${quad[i]}`));
  }
});
test('صورة بلا ورقة لا تُقص', () => {
  const W = 200, H = 200, d = new Uint8ClampedArray(W * H * 4).fill(120); assert.equal(detectPaper({ data: d, width: W, height: H }), null);
});
test('بعد الفلتر: الخلفية بيضاء رغم الظل، والكتابة غامقة، والختم يبقى أزرق', () => {
  const { img, quad } = photo(), page = flatten(img, quad, { maxSide: 700 });
  for (const mode of ['color', 'bw', 'gray']) {
    const r = applyFilter(page, mode); let white = 0, n = 0, dark = 0;
    for (let i = 0; i < r.data.length; i += 4) { n++; const g = (r.data[i] + r.data[i + 1] + r.data[i + 2]) / 3; if (g > 240) white++; if (g < 70) dark++; }
    assert.ok(white / n > 0.8, `${mode} أبيض ${white / n}`); assert.ok(dark / n > 0.04, `${mode} غامق ${dark / n}`);
  }
  const c = applyFilter(page, 'color'); let blue = 0; for (let i = 0; i < c.data.length; i += 4) if (c.data[i + 2] > 120 && c.data[i + 2] - c.data[i] > 80) blue++;
  assert.ok(blue > 500, `أزرق ${blue}`);
});
test('اللف ربع دورة يبدل الأبعاد والأركان', () => {
  const d = new Uint8ClampedArray(20 * 10 * 4).fill(255); d[0] = d[1] = d[2] = 0;
  const r = flatten({ data: d, width: 20, height: 10 }, null, { turns: 1 }); assert.deepEqual([r.width, r.height], [10, 20]); assert.ok(r.data[(9) * 4] < 40);
});
