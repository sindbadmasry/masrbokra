// قارئ الأرقام العربية، وتنظيف النص، وحجم الملف (أشكال مرسومة بخط المتصفح محفوظة كصورة صغيرة): npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { numbersInLine, fixLine } from '../js/digits.js';
import { cleanText } from '../js/ocr.js';
import { parseSize } from '../js/docscan.js';
const { lines } = JSON.parse(fs.readFileSync(new URL('./digits.fixture.json', import.meta.url), 'utf8'));
const gray = (l) => { const d = new Uint8Array(l.w * l.h); let i = 0; l.runs.forEach((n, k) => { d.fill(k % 2 ? 0 : 255, i, i + n); i += n; }); return { data: d, width: l.w, height: l.h }; };
const box = (l) => ({ x0: 0, y0: 0, x1: l.w, y1: l.h });

test('الأرقام العربية تُقرأ في خطوط مختلفة', () => { for (const l of lines.filter(x => x.num)) assert.deepEqual(numbersInLine(gray(l), box(l)).map(n => n.text), [l.num], l.font); });
test('الكلام العربي والأرقام الإنجليزية لا تتحول', () => {
  for (const l of lines.filter(x => !x.num)) { const words = [{ text: l.text, confidence: 90, bbox: box(l) }]; assert.equal(fixLine(gray(l), { bbox: box(l), words }), null, `${l.font} ${l.text}`); }
});
test('التصحيح يستبدل الرموز بالرقم', () => { const l = lines.find(x => x.num); assert.equal(fixLine(gray(l), { bbox: box(l), words: [{ text: '/0/71', confidence: 40, bbox: box(l) }] }), l.num); });
test('تنظيف النص', () => { assert.equal(cleanText('\u200fالمبلغ  ، 350\u200e\n|  |\nالجمعـــية'), 'المبلغ، 350\nالجمعية'); });
test('الحجم المكتوب باليد', () => { assert.equal(parseSize('٣٠٠', 'kb'), 307200); assert.equal(parseSize('1.5', 'mb'), 1572864); assert.equal(parseSize('كبير', 'kb'), 0); });
