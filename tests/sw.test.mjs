// كل وحدات JavaScript يجب أن تكون في قائمة التخزين المسبق حتى يفتح التطبيق بدون إنترنت
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';

const ROOT = new URL('..', import.meta.url).pathname;

test('عامل الخدمة يخزّن كل ملفات التطبيق', () => {
  const sw = fs.readFileSync(ROOT + 'sw.js', 'utf8');
  const files = ['js', 'js/finance'].flatMap(d => fs.readdirSync(ROOT + d).filter(f => f.endsWith('.js')).map(f => `./${d}/${f}`));
  files.push('./js/vendor/firebase.js', './index.html', './css/style.css');
  for (const f of files) assert.ok(sw.includes(`'${f}'`), `ناقص من APP_SHELL: ${f}`);
});
