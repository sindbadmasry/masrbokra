/* =========================================================
   إضافة مستند: كاميرا بسكانر، صور وملفات PDF، فلاتر، ترتيب، ودمج في ملف PDF واحد
   scanDocuments() يعيد [{ name, mime, bytes, pages }] أو null إذا ألغى المستخدم
   ========================================================= */
import { detectPaper, flatten, applyFilter, FILTERS } from './scanimage.js';
import { mergePdf, pdfPages, splitPdf } from './docpdf.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const blobOf = (c, q) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
const FULL = () => [[0, 0], [1, 0], [1, 1], [0, 1]];

async function pixels(blob, maxSide) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('تعذر قراءة الصورة')); i.src = url; });
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight)), c = canvasOf(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k)), g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return g.getImageData(0, 0, c.width, c.height);
  } finally { URL.revokeObjectURL(url); }
}
const toCanvas = (img) => { const c = canvasOf(img.width, img.height); c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0); return c; };
/** الصفحة النهائية. maxSide صغير للمعاينة وكبير للحفظ */
const render = async (p, maxSide) => toCanvas(applyFilter(flatten(await pixels(p.blob, Math.min(3000, maxSide * 1.6)), p.quad, { maxSide, turns: p.turns }), p.mode));

export function scanDocuments({ toast = () => {}, name = '', start = '', initial = null } = {}) {
  return new Promise((done) => {
    let pages = [], stream = null, timer = null, busy = false, merge = true, file = name || 'مستند', seq = 0;
    const back = document.activeElement, el = document.createElement('div');
    el.className = 'ds'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'إضافة مستند');
    document.body.appendChild(el); document.body.classList.add('xp-open');
    const $ = (s) => el.querySelector(s);
    const stop = () => { clearTimeout(timer); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
    const finish = (v) => { stop(); pages.forEach(p => p.thumb && URL.revokeObjectURL(p.thumb)); document.removeEventListener('keydown', key, true); el.remove(); document.body.classList.remove('xp-open'); if (back && back.isConnected) back.focus({ preventScroll: true }); done(v); };
    const leave = () => { if (!pages.length || confirm(initial ? 'الخروج بدون حفظ التعديل؟ المستند المحفوظ يبقى كما هو.' : 'إلغاء المستند؟ الصفحات التي صورتها لن تُحفظ.')) finish(null); };
    const key = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); if ($('.ds-cam, .ds-edit')) list(); else leave(); } };
    document.addEventListener('keydown', key, true);
    const wait = (on, text = 'جارٍ المعالجة...') => { busy = on; let w = $('.ds-wait'); if (on && !w) { w = document.createElement('div'); w.className = 'ds-wait'; w.innerHTML = `<i class="fas fa-circle-notch fa-spin"></i> <span>${text}</span>`; el.appendChild(w); } else if (!on && w) w.remove(); return new Promise(r => setTimeout(r, 20)); };
    const thumb = async (p) => { if (p.mime === 'application/pdf') return; const c = await render(p, 420); if (p.thumb) URL.revokeObjectURL(p.thumb); p.thumb = URL.createObjectURL(await blobOf(c, 0.8)); };
    const addImage = async (blob, label, scanned) => { const img = await pixels(blob, 900), quad = detectPaper(img), p = { id: ++seq, mime: 'image/jpeg', blob, name: label, quad: quad || FULL(), mode: quad || scanned ? 'color' : 'photo', turns: 0, use: true, n: 1 }; await thumb(p); pages.push(p); return p; };

    /** صفحات PDF منفصلة: المصوَّرة منها تُقص وتُفلتر، وكلها تُرتَّب وتُستبعد */
    async function unpack(bytes, label) {
      const parts = await splitPdf(bytes), rows = [];
      for (const [i, x] of parts.entries()) {
        const p = { id: ++seq, mime: x.mime, name: parts.length > 1 ? `${label} — صفحة ${i + 1}` : label, use: true, n: 1 };
        // صفحة سبق تحسينها: تبدأ كما هي حتى لا تُفلتر مرتين
        if (x.mime === 'image/jpeg') { Object.assign(p, { blob: new Blob([x.bytes], { type: x.mime }), quad: FULL(), mode: 'original', turns: 0 }); await thumb(p); } else p.bytes = x.bytes;
        rows.push(p);
      }
      return rows;
    }
    async function addFiles(files) {
      await wait(true, 'جارٍ قراءة الملفات...');
      for (const f of files) {
        try {
          if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) { if (f.size > 15e6) throw new Error('أكبر من 15 ميجا'); const bytes = new Uint8Array(await f.arrayBuffer()); pages.push({ id: ++seq, mime: 'application/pdf', bytes, name: f.name.replace(/\.pdf$/i, ''), use: true, n: await pdfPages(bytes) }); }
          else if (/^image\//.test(f.type)) await addImage(f, f.name.replace(/\.\w+$/, ''));
          else throw new Error('نوع غير مدعوم. المسموح صور وPDF');
        } catch (e) { toast(`${f.name}: ${e.message}`, 'error'); }
      }
      const last = pages[pages.length - 1];
      await wait(false); list();
      // صورة واحدة من الهاتف: تفتح على أدوات السكانر مباشرة
      if (files.length === 1 && last && last.thumb) edit(last).catch(e => toast(e.message, 'error'));
    }

    /* ---------------- القائمة ---------------- */
    function list() {
      stop();
      const on = pages.filter(p => p.use), total = on.reduce((n, p) => n + p.n, 0);
      el.innerHTML = `<div class="ds-head"><button type="button" class="icon-btn" data-ds="cancel" aria-label="إغلاق"><i class="fas fa-times"></i></button><h3>${initial ? 'تعديل المستند بالسكانر' : 'إضافة مستند'}</h3></div>
        <div class="ds-main">
          <div class="ds-add"><button type="button" class="btn btn-primary" data-ds="camera"><i class="fas fa-camera"></i> ${pages.length ? 'تصوير صفحة أخرى' : 'تصوير بالكاميرا'}</button><label class="btn btn-outline"><i class="fas fa-folder-open"></i> صور أو PDF<input type="file" class="visually-hidden" data-ds-file accept="image/*,application/pdf" multiple></label></div>
          ${pages.length ? `<p class="muted-note">${on.length} من ${pages.length} ملف ضمن المستند، ${total} صفحة. ألغِ العلامة لاستبعاد أي ملف.</p><div class="ds-list">${pages.map((p, i) => `<div class="ds-row ${p.use ? '' : 'off'}"><input type="checkbox" data-ds-use="${i}" ${p.use ? 'checked' : ''} aria-label="ضمن المستند: ${esc(p.name)}"><button type="button" class="ds-thumb" data-ds="edit" data-i="${i}" ${p.thumb ? '' : 'disabled'} aria-label="تعديل ${esc(p.name)}">${p.thumb ? `<img src="${p.thumb}" alt="">` : '<i class="fas fa-file-pdf"></i>'}</button><div class="ds-info"><b>${esc(p.name)}</b><small>${p.mime === 'application/pdf' ? `PDF • ${p.n} صفحة` : (FILTERS.find(f => f[0] === p.mode) || [])[1]}</small></div><div class="ds-acts">${p.thumb ? `<button type="button" class="icon-btn mini" data-ds="edit" data-i="${i}" title="قص وفلاتر" aria-label="قص وفلاتر"><i class="fas fa-crop-simple"></i></button>` : p.bytes && !p.single ? `<button type="button" class="icon-btn mini" data-ds="split" data-i="${i}" title="تعديل الصفحات بالسكانر" aria-label="تعديل الصفحات بالسكانر"><i class="fas fa-crop-simple"></i></button>` : ''}<button type="button" class="icon-btn mini" data-ds="up" data-i="${i}" ${i ? '' : 'disabled'} title="لأعلى" aria-label="لأعلى"><i class="fas fa-arrow-up"></i></button><button type="button" class="icon-btn mini" data-ds="down" data-i="${i}" ${i < pages.length - 1 ? '' : 'disabled'} title="لأسفل" aria-label="لأسفل"><i class="fas fa-arrow-down"></i></button><button type="button" class="icon-btn mini" data-ds="del" data-i="${i}" title="حذف" aria-label="حذف" style="color:var(--danger)"><i class="fas fa-trash"></i></button></div></div>`).join('')}</div>` : '<div class="fin-empty"><i class="fas fa-file-lines"></i><p>صوّر الورقة بالكاميرا، أو اختر صوراً وملفات PDF. يمكنك إضافة أكثر من صفحة ودمجها.</p></div>'}
        </div>
        ${pages.length ? `<div class="ds-foot"><label>اسم المستند<input class="input-field" data-ds-name value="${esc(file)}" maxlength="90"></label>${on.length > 1 ? `<label class="inline-check"><input type="checkbox" data-ds-merge ${merge ? 'checked' : ''}> دمج الكل في ملف PDF واحد</label>` : ''}<button type="button" class="btn btn-success" data-ds="save" ${on.length ? '' : 'disabled'}><i class="fas fa-check"></i> تم (${total} صفحة)</button></div>` : ''}`;
      if (!pages.length) $('[data-ds="camera"]').focus();
    }

    /* ---------------- الكاميرا ---------------- */
    async function camera() {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no camera');
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
      } catch (e) { toast(e.name === 'NotAllowedError' ? 'اسمح للبرنامج باستخدام الكاميرا من إعدادات المتصفح، أو استخدم «صور أو PDF»' : 'لم أجد كاميرا. استخدم «صور أو PDF»', 'warning'); return list(); }
      const track = stream.getVideoTracks()[0], torch = track.getCapabilities && (track.getCapabilities() || {}).torch; let light = false, shots = 0, quad = null;
      el.innerHTML = `<div class="ds-cam"><video playsinline muted autoplay></video><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points=""/></svg><p class="ds-hint">ضع الورقة كاملة داخل الشاشة</p><div class="ds-bar"><button type="button" data-cam="done">رجوع</button><button type="button" class="ds-shot" data-cam="shot" aria-label="التقاط"></button>${torch ? '<button type="button" data-cam="torch"><i class="fas fa-bolt"></i> فلاش</button>' : '<span></span>'}</div></div>`;
      const v = $('video'), poly = $('polygon'), cam = $('.ds-cam'), hint = $('.ds-hint'); v.srcObject = stream; await v.play().catch(() => {});
      const frame = (max) => { const k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight)), c = canvasOf(Math.round(v.videoWidth * k), Math.round(v.videoHeight * k)); c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0, c.width, c.height); return c; };
      const look = () => {
        if (!stream) return;
        if (!busy && v.videoWidth) { const c = frame(480); quad = detectPaper(c.getContext('2d').getImageData(0, 0, c.width, c.height)); const s = Math.min(v.clientWidth / v.videoWidth, v.clientHeight / v.videoHeight), ox = (v.clientWidth - v.videoWidth * s) / 2, oy = (v.clientHeight - v.videoHeight * s) / 2; poly.setAttribute('points', quad ? quad.map(([x, y]) => `${(ox + x * v.videoWidth * s) / v.clientWidth * 100},${(oy + y * v.videoHeight * s) / v.clientHeight * 100}`).join(' ') : ''); hint.textContent = quad ? 'تم تحديد الورقة. اضغط للتصوير' : 'ضع الورقة كاملة داخل الشاشة'; }
        timer = setTimeout(look, 260);
      };
      look();
      cam.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-cam]'); if (!b || busy) return;
        if (b.dataset.cam === 'done') return list();
        if (b.dataset.cam === 'torch') { light = !light; track.applyConstraints({ advanced: [{ torch: light }] }).catch(() => {}); return; }
        if (!v.videoWidth) return;
        const c = frame(3000); cam.classList.add('flash'); setTimeout(() => cam.classList.remove('flash'), 160); if (navigator.vibrate) navigator.vibrate(25);
        await wait(true); try { await addImage(await blobOf(c, 0.94), `صفحة ${seq + 1}`, true); shots++; } catch (x) { toast(x.message, 'error'); } await wait(false);
        const d = $('[data-cam="done"]'); if (d) { d.textContent = `تم (${shots})`; d.classList.add('ok'); }
      });
    }

    /* ---------------- القص والفلاتر ---------------- */
    async function edit(p) {
      stop(); await wait(true);
      const src = await pixels(p.blob, 1100), small = toCanvas(src); let quad = p.quad.map(x => [...x]), mode = p.mode, turns = p.turns, tab = 'filter', flat = null;
      el.innerHTML = `<div class="ds-edit"><div class="ds-head"><button type="button" class="icon-btn" data-ed="back" aria-label="رجوع"><i class="fas fa-arrow-right"></i></button><h3>${esc(p.name)}</h3><button type="button" class="btn btn-success btn-sm" data-ed="ok"><i class="fas fa-check"></i> تطبيق</button></div><div class="ds-stage"></div><div class="ds-tools"></div></div>`;
      const stage = $('.ds-stage'), tools = $('.ds-tools');
      const draw = () => {
        const btn = (k, l, i, on) => `<button type="button" class="chip ${on ? 'on' : ''}" data-ed="${k}">${i ? `<i class="fas ${i}"></i> ` : ''}${l}</button>`;
        tools.innerHTML = `<div class="fin-chips">${btn('tab-crop', 'الحواف', 'fa-crop-simple', tab === 'crop')}${btn('tab-filter', 'الفلاتر', 'fa-wand-magic-sparkles', tab === 'filter')}${btn('turn', 'تدوير', 'fa-rotate-right')}</div><div class="fin-chips">${tab === 'crop' ? btn('auto', 'تحديد تلقائي', 'fa-expand') + btn('full', 'الصورة كاملة', 'fa-image') : FILTERS.map(([k, l]) => btn(`f-${k}`, l, '', k === mode)).join('')}</div>`;
        stage.innerHTML = '';
        if (tab === 'filter') { flat = flat || flatten(src, quad, { maxSide: 1000, turns }); stage.appendChild(toCanvas(applyFilter(flat, mode))); return; }
        const box = document.createElement('div'); box.className = 'ds-crop'; box.style.aspectRatio = `${src.width}/${src.height}`; box.style.setProperty('--r', src.width / src.height); box.appendChild(small);
        box.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="${quad.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')}"/></svg>${quad.map(([x, y], i) => `<button type="button" class="ds-corner" data-c="${i}" style="left:${x * 100}%;top:${y * 100}%" aria-label="ركن ${i + 1}"></button>`).join('')}`);
        stage.appendChild(box);
      };
      stage.addEventListener('pointerdown', (e) => {
        const c = e.target.closest('.ds-corner'); if (!c) return; e.preventDefault(); c.setPointerCapture(e.pointerId); const box = c.parentElement, r = box.getBoundingClientRect(), i = +c.dataset.c;
        const move = (m) => { quad[i] = [Math.min(1, Math.max(0, (m.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (m.clientY - r.top) / r.height))]; c.style.left = `${quad[i][0] * 100}%`; c.style.top = `${quad[i][1] * 100}%`; box.querySelector('polygon').setAttribute('points', quad.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')); flat = null; };
        const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); }; c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
      });
      $('.ds-edit').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-ed]'); if (!b || busy) return; const k = b.dataset.ed;
        if (k === 'back') return list();
        if (k === 'ok') { Object.assign(p, { quad, mode, turns }); await wait(true); await thumb(p); await wait(false); return list(); }
        if (k.startsWith('tab-')) tab = k.slice(4); else if (k === 'turn') { turns = (turns + 1) % 4; flat = null; tab = 'filter'; } else if (k === 'full') { quad = FULL(); flat = null; } else if (k === 'auto') { quad = detectPaper(src) || (toast('لم أجد حواف واضحة. حرّك الأركان بيدك', 'warning'), quad); flat = null; } else mode = k.slice(2);
        draw();
      });
      draw(); await wait(false);
    }

    async function save() {
      const on = pages.filter(p => p.use); await wait(true, 'جارٍ تجهيز الملف...');
      try {
        const parts = []; for (const p of on) { if (p.bytes) { parts.push({ mime: p.mime, bytes: p.bytes, n: p.n, name: p.name }); continue; } const c = await render(p, 2000); let b = await blobOf(c, 0.8); if (b.size > 9e5) b = await blobOf(c, 0.62); parts.push({ mime: 'image/jpeg', bytes: new Uint8Array(await b.arrayBuffer()), n: 1, name: p.name }); }
        const title = (file || 'مستند').trim().replace(/[\\/:*?"<>|]/g, '-') || 'مستند', out = [];
        if (merge || parts.length === 1) out.push({ name: `${title}.pdf`, mime: 'application/pdf', bytes: parts.length === 1 && parts[0].mime === 'application/pdf' ? parts[0].bytes : await mergePdf(parts, title), pages: parts.reduce((n, p) => n + p.n, 0) });
        else for (const [i, p] of parts.entries()) out.push({ name: `${title} ${i + 1}.pdf`, mime: 'application/pdf', bytes: p.mime === 'application/pdf' ? p.bytes : await mergePdf([p], `${title} ${i + 1}`), pages: p.n });
        const big = out.find(f => f.bytes.length > 15e6); if (big) throw new Error('المستند أكبر من 15 ميجا. استبعد بعض الملفات أو احفظها في أكثر من مستند');
        finish(out);
      } catch (e) { await wait(false); toast(e.message || 'تعذر تجهيز الملف', 'error'); }
    }

    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ds]'); if (!b || busy || b.disabled) return; const i = +b.dataset.i, k = b.dataset.ds;
      if (k === 'split') { const p = pages[i]; wait(true, 'جارٍ فتح الصفحات...').then(() => unpack(p.bytes, p.name)).then(async (rows) => { rows.forEach(r => { if (r.bytes) r.single = true; }); await wait(false); pages.splice(i, 1, ...rows); if (rows.every(r => r.bytes)) toast('هذا الملف نصي وليس صورة، فلا يحتاج سكانر. يمكنك ترتيب صفحاته أو استبعادها', 'warning'); list(); if (rows.length === 1 && rows[0].thumb) edit(rows[0]); }).catch(async (e) => { await wait(false); toast(e.message, 'error'); }); return; }
      if (k === 'cancel') leave(); else if (k === 'camera') camera(); else if (k === 'edit') edit(pages[i]).catch(x => { wait(false); toast(x.message, 'error'); list(); }); else if (k === 'save') save();
      else if (k === 'del') { pages.splice(i, 1); list(); } else if (k === 'up' || k === 'down') { const j = i + (k === 'up' ? -1 : 1); [pages[i], pages[j]] = [pages[j], pages[i]]; list(); }
    });
    el.addEventListener('change', (e) => { const t = e.target; if ('dsFile' in t.dataset) addFiles([...t.files]); else if (t.dataset.dsUse !== undefined) { pages[+t.dataset.dsUse].use = t.checked; list(); } else if ('dsMerge' in t.dataset) merge = t.checked; });
    el.addEventListener('input', (e) => { if ('dsName' in e.target.dataset) file = e.target.value; });
    list();
    if (initial) (async () => {
      await wait(true, 'جارٍ فتح المستند...');
      try { for (const f of initial) { if (f.mime === 'application/pdf') { const rows = await unpack(f.bytes, f.name); rows.forEach(r => { if (r.bytes) r.single = true; }); pages.push(...rows); } else await addImage(new Blob([f.bytes], { type: f.mime }), f.name); } } catch (e) { await wait(false); toast(e.message, 'error'); return finish(null); }
      await wait(false); list(); if (pages.length === 1 && pages[0].thumb) edit(pages[0]).catch(e => toast(e.message, 'error'));
    })();
    else if (start === 'camera') camera();
  });
}
