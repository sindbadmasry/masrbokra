// معاينة Excel: تقرأ ملفات البرنامج نفسها (بيانات وهمية): npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderXlsx, formatValue } from '../js/xlsxpreview.js';
import { allModels } from './workbook.test.mjs';
import { sheetsOf } from '../js/finance/models.js';
import { buildWorkbook } from '../js/finance/workbook.js';

test('تنسيق الأرقام كما في Excel', () => {
  const money = '#,##0.00;[Red]\\(#,##0.00\\);"-"';
  assert.equal(formatValue(1234.5, money), '1,234.50'); assert.equal(formatValue(-1234.5, money), '(1,234.50)'); assert.equal(formatValue(0, money), '-');
  assert.equal(formatValue(0.125, '0.0%'), '12.5%'); assert.equal(formatValue(45292, 'yyyy/mm/dd'), '2024/01/01'); assert.equal(formatValue(7), '7'); assert.equal(formatValue(-3, '#,##0'), '-3');
});
test('كل الملفات المالية تُعاين، والدمج يحافظ على عدد الأعمدة', async () => {
  for (const [name, m] of Object.entries(allModels())) {
    const sheets = await renderXlsx(buildWorkbook({ title: m.title, sheets: sheetsOf(m) }));
    assert.equal(sheets.length, sheetsOf(m).length, name);
    for (const s of sheets) {
      assert.ok(!/undefined|NaN/.test(s.html), name);
      const cols = (s.html.match(/<col style/g) || []).length;
      for (const tr of s.html.split('<tr').slice(1)) { const n = [...tr.matchAll(/<td([^>]*)>/g)].reduce((a, [, x]) => a + +((x.match(/colspan="(\d+)"/) || [0, 1])[1]), 0); assert.ok(n <= cols, `${name}: ${n} > ${cols}`); }
    }
  }
});
