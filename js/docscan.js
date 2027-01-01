/* =========================================================
   إضافة مستند: كاميرا بسكانر، صور وملفات PDF، فلاتر، ترتيب، ودمج في ملف PDF واحد
   scanDocuments() يعيد [{ name, mime, bytes, pages }] أو null إذا ألغى المستخدم
   ========================================================= */
import { detectPaper, flatten, applyFilter, FILTERS } from './scanimage.js';
import { mergePdf, pdfPages, splitPdf, renderPdf } from './docpdf.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const blobOf = (c, q) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
let autoShot = true;
/** الهاتف واللوحي: كاميرا الجهاز نفسها، بدقتها ومعالجتها الكاملة. بث الفيديو داخل الصفحة أضعف منها كثيراً */
const phone = () => matchMedia('(pointer: coarse)').matches;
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

/* ---------------- المعالجة في الخلفية ---------------- */
let crew = null, jobs = new Map(), jobNo = 0;
function work(msg, here) {
  if (crew === null) {
    try { crew = new Worker(new URL('./scanworker.js', import.meta.url), { type: 'module' }); crew.onmessage = ({ data }) => { const j = jobs.get(data.id); if (!j) return; jobs.delete(data.id); if (data.error) j.no(new Error(data.error)); else j.ok(data.r); }; crew.onerror = () => { crew = false; const all = [...jobs.values()]; jobs.clear(); all.forEach(j => { try { j.ok(j.here()); } catch (e) { j.no(e); } }); }; } catch (e) { crew = false; }
  }
  return new Promise((ok, no) => { if (!crew) { try { ok(here()); } catch (e) { no(e); } return; } const id = ++jobNo; jobs.set(id, { ok, no, here }); crew.postMessage({ id, ...msg }); });
}
const detect = (img, opts) => work({ job: 'detect', img: { data: img.data, width: img.width, height: img.height }, opts }, () => detectPaper(img, opts));
const develop = (img, quad, opts, mode) => work({ job: 'page', img: { data: img.data, width: img.width, height: img.height }, quad, opts, mode }, () => applyFilter(flatten(img, quad, opts), mode));
const toCanvas = (img) => { const c = canvasOf(img.width, img.height); c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0); return c; };
/** الصفحة النهائية. maxSide صغير للمعاينة وكبير للحفظ */
export const renderPage = async (p, maxSide) => toCanvas(await develop(await pixels(p.blob, Math.min(4200, maxSide * 1.7)), p.quad, { maxSide, turns: p.turns }, p.mode));
const sizeText = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(n < 10485760 ? 2 : 1)} ميجا` : `${Math.max(1, Math.round(n / 1024))} كيلو`;
/** الأحجام المكتوبة باليد: «300» كيلو أو «1.5» ميجا، بأرقام عربية أو إنجليزية */
export const parseSize = (v, unit) => { const n = Number(String(v || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٫,]/g, '.').trim()); return n > 0 ? Math.round(n * (unit === 'mb' ? 1048576 : 1024)) : 0; };
/**
 * صفحات JPEG مجموعها لا يزيد عن limit: يبحث عن أعلى جودة ممكنة، ثم يصغّر الأبعاد لو لزم
 * canvases → [Uint8Array]. يرمي أصغر حجم ممكن لو تعذر الوصول
 */
export async function fitPages(canvases, limit) {
  const enc = async (k, q) => { const out = []; for (const c of canvases) { let s = c; if (k < 1) { s = canvasOf(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k))); const g = s.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, s.width, s.height); g.drawImage(c, 0, 0, s.width, s.height); } out.push(new Uint8Array(await (await blobOf(s, q)).arrayBuffer())); } return out; }, size = (a) => a.reduce((n, b) => n + b.length, 0);
  let least = Infinity;
  for (const k of [1, 0.8, 0.64, 0.5, 0.4, 0.32]) {
    let lo = k > 0.45 ? 0.34 : 0.2, hi = 0.92, best = await enc(k, lo); const n = size(best); least = Math.min(least, n); if (n > limit) continue;
    for (let i = 0; i < 5; i++) { const q = (lo + hi) / 2, x = await enc(k, q); if (size(x) <= limit) { best = x; lo = q; } else hi = q; }
    return best;
  }
  throw Object.assign(new Error(`أصغر حجم ممكن مع بقاء الكتابة مقروءة حوالي ${sizeText(least)}. اكتب حجماً أكبر أو استبعد بعض الصفحات`), { least });
}

export function scanDocuments({ toast = () => {}, name = '', start = '', initial = null, device = false, ocr = false } = {}) {
  return new Promise((done) => {
    let pages = [], stream = null, timer = null, busy = false, merge = true, file = name || (device ? `مستند ${new Date().toLocaleDateString('en-CA')}` : 'مستند'), seq = 0, limit = '', unit = 'kb', english = false;
    let saved = false, ready = [];
    const back = document.activeElement, el = document.createElement('div');
    el.className = 'ds'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'إضافة مستند');
    document.body.appendChild(el); document.body.classList.add('xp-open');
    const $ = (s) => el.querySelector(s);
    const stop = () => { clearTimeout(timer); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
    const finish = (v) => { stop(); pages.forEach(p => p.thumb && URL.revokeObjectURL(p.thumb)); document.removeEventListener('keydown', key, true); el.remove(); document.body.classList.remove('xp-open'); if (back && back.isConnected) back.focus({ preventScroll: true }); done(v); };
    const leave = () => { if (!pages.length || saved || confirm(initial ? 'الخروج بدون حفظ التعديل؟ المستند المحفوظ يبقى كما هو.' : 'إلغاء المستند؟ الصفحات التي صورتها لن تُحفظ.')) finish(null); };
    const key = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); if ($('.ds-cam, .ds-edit, #ds-out, [data-ds="download"]')) list(); else leave(); } };
    document.addEventListener('keydown', key, true);
    const wait = (on, text = 'جارٍ المعالجة...') => { busy = on; let w = $('.ds-wait'); if (on && !w) { w = document.createElement('div'); w.className = 'ds-wait'; w.innerHTML = `<i class="fas fa-circle-notch fa-spin"></i> <span>${text}</span>`; el.appendChild(w); } else if (!on && w) w.remove(); return new Promise(r => setTimeout(r, 20)); };
    const thumb = async (p) => { if (p.mime === 'application/pdf') return; const c = await renderPage(p, 520); if (p.thumb) URL.revokeObjectURL(p.thumb); p.thumb = URL.createObjectURL(await blobOf(c, 0.8)); };
    const addImage = async (blob, label, scanned) => { const quad = await detect(await pixels(blob, 1200)), p = { id: ++seq, mime: 'image/jpeg', blob, name: label, quad: quad || FULL(), mode: quad || scanned ? 'color' : 'photo', turns: 0, use: true, n: 1 }; await thumb(p); pages.push(p); return p; };

    /** صفحات PDF منفصلة: المصوَّرة منها تُقص وتُفلتر، وكلها تُرتَّب وتُستبعد */
    async function unpack(bytes, label) {
      const parts = await splitPdf(bytes), rows = [], drawn = parts.some(x => x.mime !== 'image/jpeg') ? await renderPdf(bytes, { maxSide: 2600 }) : [];
      for (const [i, x] of parts.entries()) {
        // تبدأ كما هي حتى لا تُفلتر صفحة سبق تحسينها مرتين
        const p = { id: ++seq, mime: 'image/jpeg', name: parts.length > 1 ? `${label} — صفحة ${i + 1}` : label, use: true, n: 1, blob: x.mime === 'image/jpeg' ? new Blob([x.bytes], { type: x.mime }) : drawn[i], quad: FULL(), mode: 'original', turns: 0 };
        await thumb(p); rows.push(p);
      }
      return rows;
    }
    async function addFiles(files, shot = false) {
      if (!files.length) return;
      await wait(true, 'جارٍ قراءة الملفات...');
      for (const f of files) {
        try {
          if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) { if (f.size > 15e6) throw new Error('أكبر من 15 ميجا'); const bytes = new Uint8Array(await f.arrayBuffer()); pages.push({ id: ++seq, mime: 'application/pdf', bytes, name: f.name.replace(/\.pdf$/i, ''), use: true, n: await pdfPages(bytes) }); }
          else if (/^image\//.test(f.type)) await addImage(f, shot ? `صفحة ${seq + 1}` : f.name.replace(/\.\w+$/, ''), shot);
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
      el.innerHTML = `<div class="ds-head"><button type="button" class="icon-btn" data-ds="cancel" aria-label="إغلاق"><i class="fas fa-times"></i></button><h3>${initial ? 'تعديل المستند بالسكانر' : ocr ? 'قراءة النصوص' : device ? 'السكانر' : 'إضافة مستند'}</h3></div>
        <div class="ds-main">
          <div class="ds-add">${phone() ? `<label class="btn btn-primary ds-native"><i class="fas fa-camera"></i> ${pages.length ? 'تصوير صفحة أخرى' : 'تصوير بالكاميرا'}<input type="file" class="visually-hidden" data-ds-file data-ds-cam accept="image/*" capture="environment"></label>` : `<button type="button" class="btn btn-primary" data-ds="camera"><i class="fas fa-camera"></i> ${pages.length ? 'تصوير صفحة أخرى' : 'تصوير بالكاميرا'}</button>`}<label class="btn btn-outline"><i class="fas fa-folder-open"></i> صور أو PDF<input type="file" class="visually-hidden" data-ds-file accept="image/*,application/pdf" multiple></label>${phone() ? '<button type="button" class="link-btn ds-live" data-ds="camera">تصوير سريع لصفحات كثيرة (جودة أقل)</button>' : ''}</div>
          ${pages.length ? `<p class="muted-note">${on.length} من ${pages.length} ملف ضمن المستند، ${total} صفحة. ألغِ العلامة لاستبعاد أي ملف.</p><div class="ds-list">${pages.map((p, i) => `<div class="ds-row ${p.use ? '' : 'off'}"><input type="checkbox" data-ds-use="${i}" ${p.use ? 'checked' : ''} aria-label="ضمن المستند: ${esc(p.name)}"><button type="button" class="ds-thumb" data-ds="edit" data-i="${i}" ${p.thumb ? '' : 'disabled'} aria-label="تعديل ${esc(p.name)}">${p.thumb ? `<img src="${p.thumb}" alt="">` : '<i class="fas fa-file-pdf"></i>'}</button><div class="ds-info"><b>${esc(p.name)}</b><small>${p.mime === 'application/pdf' ? `PDF • ${p.n} صفحة` : (FILTERS.find(f => f[0] === p.mode) || [])[1]}</small></div><div class="ds-acts">${p.thumb ? `<button type="button" class="icon-btn mini" data-ds="edit" data-i="${i}" title="قص وفلاتر" aria-label="قص وفلاتر"><i class="fas fa-crop-simple"></i></button>` : p.bytes ? `<button type="button" class="icon-btn mini" data-ds="split" data-i="${i}" title="تعديل الصفحات بالسكانر" aria-label="تعديل الصفحات بالسكانر"><i class="fas fa-crop-simple"></i></button>` : ''}<button type="button" class="icon-btn mini" data-ds="up" data-i="${i}" ${i ? '' : 'disabled'} title="لأعلى" aria-label="لأعلى"><i class="fas fa-arrow-up"></i></button><button type="button" class="icon-btn mini" data-ds="down" data-i="${i}" ${i < pages.length - 1 ? '' : 'disabled'} title="لأسفل" aria-label="لأسفل"><i class="fas fa-arrow-down"></i></button><button type="button" class="icon-btn mini" data-ds="del" data-i="${i}" title="حذف" aria-label="حذف" style="color:var(--danger)"><i class="fas fa-trash"></i></button></div></div>`).join('')}</div>` : '<div class="fin-empty"><i class="fas fa-file-lines"></i><p>صوّر الورقة بالكاميرا، أو اختر صوراً وملفات PDF. يمكنك إضافة أكثر من صفحة ودمجها.</p></div>'}
        </div>
        ${pages.length ? `<div class="ds-foot"><label ${ocr ? 'hidden' : ''}>اسم المستند<input class="input-field" data-ds-name value="${esc(file)}" maxlength="90"></label>${on.length > 1 && !ocr ? `<label class="inline-check"><input type="checkbox" data-ds-merge ${merge ? 'checked' : ''}> دمج الكل في ملف PDF واحد</label>` : ''}${ocr ? `<label class="inline-check"><input type="checkbox" data-ds-eng ${english ? 'checked' : ''}> في الورقة كلام إنجليزي</label>` : `<div class="ds-size"><label for="ds-limit">أقصى حجم للملف</label><input id="ds-limit" class="input-field" data-ds-limit inputmode="decimal" placeholder="بدون" value="${esc(limit)}"><select class="input-field" data-ds-unit aria-label="وحدة الحجم"><option value="kb" ${unit === 'kb' ? 'selected' : ''}>كيلوبايت</option><option value="mb" ${unit === 'mb' ? 'selected' : ''}>ميجابايت</option></select></div>`}<div class="btn-row">${ocr ? '' : `<button type="button" class="btn btn-success" data-ds="save" ${on.length ? '' : 'disabled'}><i class="fas fa-check"></i> ${device ? 'حفظ PDF' : 'تم'} (${total} صفحة)</button>`}${ocr || device ? `<button type="button" class="btn ${ocr ? 'btn-success' : 'btn-outline'}" data-ds="ocr" ${on.length ? '' : 'disabled'}><i class="fas fa-font"></i> قراءة النص</button>` : ''}</div></div>` : ''}`;
      if (!pages.length) ($('.ds-native input') || $('[data-ds="camera"]')).focus();
    }

    /* ---------------- الكاميرا ---------------- */
    async function camera() {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no camera');
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
        const tr = stream.getVideoTracks()[0], cap = tr.getCapabilities ? tr.getCapabilities() : {}; if ((cap.focusMode || []).includes('continuous')) tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      } catch (e) { toast(e.name === 'NotAllowedError' ? 'اسمح للبرنامج باستخدام الكاميرا من إعدادات المتصفح، أو استخدم «صور أو PDF»' : 'لم أجد كاميرا. استخدم «صور أو PDF»', 'warning'); return list(); }
      const track = stream.getVideoTracks()[0], torch = track.getCapabilities && (track.getCapabilities() || {}).torch; const photo = window.ImageCapture ? new window.ImageCapture(track) : null; let light = false, shots = 0, quad = null, last = null, calm = 0, auto = autoShot, armed = true;
      el.innerHTML = `<div class="ds-cam"><video playsinline muted autoplay></video><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points=""/></svg><p class="ds-hint">ضع الورقة كاملة داخل الشاشة</p><div class="ds-bar"><button type="button" data-cam="done">رجوع</button><button type="button" class="ds-shot" data-cam="shot" aria-label="التقاط"></button><span class="ds-side"><button type="button" data-cam="auto" aria-pressed="${auto}" class="${auto ? 'ok' : ''}">تلقائي</button>${torch ? '<button type="button" data-cam="torch" aria-label="فلاش"><i class="fas fa-bolt"></i></button>' : ''}</span></div></div>`;
      const v = $('video'), poly = $('polygon'), cam = $('.ds-cam'), hint = $('.ds-hint'); v.srcObject = stream; await v.play().catch(() => {});
      const frame = (max) => { const k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight)), c = canvasOf(Math.round(v.videoWidth * k), Math.round(v.videoHeight * k)); c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0, c.width, c.height); return c; };
      const look = async () => {
        if (!stream) return;
        if (!busy && v.videoWidth) {
          const c = frame(480), img = c.getContext('2d').getImageData(0, 0, c.width, c.height); quad = await detect(img, { fast: true }); if (!stream || !poly.isConnected) return;
          const s = Math.min(v.clientWidth / v.videoWidth, v.clientHeight / v.videoHeight), ox = (v.clientWidth - v.videoWidth * s) / 2, oy = (v.clientHeight - v.videoHeight * s) / 2;
          poly.setAttribute('points', quad ? quad.map(([x, y]) => `${(ox + x * v.videoWidth * s) / v.clientWidth * 100},${(oy + y * v.videoHeight * s) / v.clientHeight * 100}`).join(' ') : '');
          const moved = quad && last ? Math.max(...quad.map((p, i) => Math.hypot(p[0] - last[i][0], p[1] - last[i][1]))) : 1; last = quad;
          if (moved > 0.12) armed = true; calm = quad && moved < 0.018 ? calm + 1 : 0;
          hint.textContent = !quad ? 'ضع الورقة كاملة داخل الشاشة' : auto && armed ? (calm ? 'ثبّت الهاتف...' : 'تم تحديد الورقة') : 'تم تحديد الورقة. اضغط للتصوير';
          if (auto && armed && calm >= 4) { calm = 0; armed = false; await shoot(); }
        }
        timer = setTimeout(look, 140);
      };
      // صورة الكاميرا الكاملة أوضح كثيراً من لقطة الفيديو
      let best = null; if (photo && photo.getPhotoCapabilities) photo.getPhotoCapabilities().then(c => { best = c.imageWidth && c.imageWidth.max ? { imageWidth: c.imageWidth.max, imageHeight: c.imageHeight.max } : null; }).catch(() => {});
      const crisp = (c) => { const s = frame(640), d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data; let e = 0; for (let i = 4; i < d.length - 4; i += 12) e += Math.abs(2 * d[i + 1] - d[i - 3] - d[i + 5]); return [c, e]; };
      const grab = async () => {
        if (photo) for (const o of best ? [best, undefined] : [undefined]) { try { const b = await Promise.race([photo.takePhoto(o), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 9000))]); if (b && b.size > 20000) return b; } catch (e) { /* المحاولة التالية */ } }
        let top = null; for (let i = 0; i < 5; i++) { const x = crisp(frame(4000)); if (!top || x[1] > top[1]) top = x; await new Promise(r => setTimeout(r, 70)); } return blobOf(top[0], 0.96);
      };
      const shoot = async () => {
        if (busy || !v.videoWidth) return; busy = true;
        cam.classList.add('flash'); setTimeout(() => cam.classList.remove('flash'), 160); if (navigator.vibrate) navigator.vibrate(25);
        try { const b = await grab(); await wait(true); await addImage(b, `صفحة ${seq + 1}`, true); shots++; armed = false; } catch (x) { toast(x.message, 'error'); } await wait(false);
        const d = $('[data-cam="done"]'); if (d) { d.textContent = `تم (${shots})`; d.classList.add('ok'); }
      };
      look();
      cam.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-cam]'); if (!b || busy) return;
        if (b.dataset.cam === 'done') return list();
        if (b.dataset.cam === 'torch') { light = !light; track.applyConstraints({ advanced: [{ torch: light }] }).catch(() => {}); return; }
        if (b.dataset.cam === 'auto') { auto = autoShot = !auto; armed = true; calm = 0; b.classList.toggle('ok', auto); b.setAttribute('aria-pressed', auto); return; }
        await shoot();
      });
    }

    /* ---------------- القص والفلاتر ---------------- */
    async function edit(p) {
      stop(); await wait(true);
      const src = await pixels(p.blob, 1700), small = toCanvas(src); let quad = p.quad.map(x => [...x]), mode = p.mode, turns = p.turns, tab = 'filter';
      el.innerHTML = `<div class="ds-edit"><div class="ds-head"><button type="button" class="icon-btn" data-ed="back" aria-label="رجوع"><i class="fas fa-arrow-right"></i></button><h3>${esc(p.name)}</h3><button type="button" class="btn btn-success btn-sm" data-ed="ok"><i class="fas fa-check"></i> تطبيق</button></div><div class="ds-stage"></div><div class="ds-tools"></div></div>`;
      const stage = $('.ds-stage'), tools = $('.ds-tools');
      let turn = 0;
      const draw = async () => {
        const my = ++turn;
        const btn = (k, l, i, on) => `<button type="button" class="chip ${on ? 'on' : ''}" data-ed="${k}">${i ? `<i class="fas ${i}"></i> ` : ''}${l}</button>`;
        tools.innerHTML = `<div class="fin-chips">${btn('tab-crop', 'الحواف', 'fa-crop-simple', tab === 'crop')}${btn('tab-filter', 'الفلاتر', 'fa-wand-magic-sparkles', tab === 'filter')}${btn('turn', 'تدوير', 'fa-rotate-right')}</div><div class="fin-chips">${tab === 'crop' ? btn('auto', 'تحديد تلقائي', 'fa-expand') + btn('full', 'الصورة كاملة', 'fa-image') : FILTERS.map(([k, l]) => btn(`f-${k}`, l, '', k === mode)).join('')}</div>`;
        stage.innerHTML = '';
        if (tab === 'filter') { const r = await develop(src, quad, { maxSide: 1400, turns }, mode); if (my === turn) { stage.innerHTML = ''; stage.appendChild(toCanvas(r)); } return; }
        const box = document.createElement('div'); box.className = 'ds-crop'; box.style.aspectRatio = `${src.width}/${src.height}`; box.style.setProperty('--r', src.width / src.height); box.appendChild(small);
        box.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="${quad.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')}"/></svg>${quad.map(([x, y], i) => `<button type="button" class="ds-corner" data-c="${i}" style="left:${x * 100}%;top:${y * 100}%" aria-label="ركن ${i + 1}"></button>`).join('')}`);
        stage.appendChild(box);
      };
      stage.addEventListener('pointerdown', (e) => {
        const c = e.target.closest('.ds-corner'); if (!c) return; e.preventDefault(); c.setPointerCapture(e.pointerId); const box = c.parentElement, r = box.getBoundingClientRect(), i = +c.dataset.c;
        const move = (m) => { quad[i] = [Math.min(1, Math.max(0, (m.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (m.clientY - r.top) / r.height))]; c.style.left = `${quad[i][0] * 100}%`; c.style.top = `${quad[i][1] * 100}%`; box.querySelector('polygon').setAttribute('points', quad.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')); };
        const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); }; c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
      });
      $('.ds-edit').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-ed]'); if (!b || busy) return; const k = b.dataset.ed;
        if (k === 'back') return list();
        if (k === 'ok') { Object.assign(p, { quad, mode, turns }); await wait(true); await thumb(p); await wait(false); return list(); }
        if (k.startsWith('tab-')) tab = k.slice(4); else if (k === 'turn') { turns = (turns + 1) % 4; tab = 'filter'; } else if (k === 'full') { quad = FULL(); } else if (k === 'auto') { quad = await detect(src) || (toast('لم أجد حواف واضحة. حرّك الأركان بيدك', 'warning'), quad); } else mode = k.slice(2);
        await draw();
      });
      await draw(); await wait(false);
    }

    async function save() {
      const on = pages.filter(p => p.use); await wait(true, 'جارٍ تجهيز الملف...');
      try {
        const title = (file || 'مستند').trim().replace(/[\\/:*?"<>|]/g, '-') || 'مستند', max = limit ? parseSize(limit, unit) : 0, out = []; if (limit && !max) throw new Error('اكتب الحجم رقماً، مثل 300');
        const groups = merge || on.length === 1 ? [on] : on.map(p => [p]), build = (parts, name) => parts.length === 1 && parts[0].mime === 'application/pdf' ? parts[0].bytes : mergePdf(parts, name);
        for (const [gi, g] of groups.entries()) {
          const name = groups.length > 1 ? `${title} ${gi + 1}` : title, n = g.reduce((a, p) => a + p.n, 0), natural = async () => { const parts = []; for (const p of g) { if (p.bytes) { parts.push({ mime: p.mime, bytes: p.bytes }); continue; } const c = await renderPage(p, 3000); let b = await blobOf(c, 0.86); if (b.size > 2.2e6) b = await blobOf(c, 0.74); parts.push({ mime: 'image/jpeg', bytes: new Uint8Array(await b.arrayBuffer()) }); } return build(parts, name); };
          let bytes = await natural();
          if (max && bytes.length > max) {
            await wait(false); await wait(true, 'جارٍ ضغط الملف...'); const canvases = [];
            for (const p of g) { if (p.bytes) for (const b of await renderPdf(p.bytes, { maxSide: 2200 })) canvases.push(toCanvas(await pixels(b, 2200))); else canvases.push(await renderPage(p, 2800)); }
            bytes = await mergePdf((await fitPages(canvases, max - 1400 - canvases.length * 700)).map(b => ({ mime: 'image/jpeg', bytes: b })), name);
          }
          out.push({ name: `${name}.pdf`, mime: 'application/pdf', bytes, pages: n });
        }
        const big = !device && out.find(f => f.bytes.length > 15e6); if (big) throw new Error('المستند أكبر من 15 ميجا. اكتب حجماً أصغر أو استبعد بعض الملفات');
        if (device) { await wait(false); return result(out); }
        finish(out);
      } catch (e) { await wait(false); toast(e.message || 'تعذر تجهيز الملف', 'error'); }
    }

    /* ---------------- حفظ على الهاتف ---------------- */
    function result(out) {
      saved = true; const files = out.map(f => new File([f.bytes], f.name, { type: f.mime })), can = navigator.canShare && navigator.canShare({ files });
      el.innerHTML = `<div class="ds-head"><button type="button" class="icon-btn" data-ds="back" aria-label="رجوع"><i class="fas fa-arrow-right"></i></button><h3>الملف جاهز</h3><button type="button" class="icon-btn" data-ds="close" aria-label="إغلاق"><i class="fas fa-times"></i></button></div><div class="ds-main"><div class="ds-list">${out.map(f => `<div class="ds-row"><span class="ds-thumb"><i class="fas fa-file-pdf"></i></span><div class="ds-info"><b>${esc(f.name)}</b><small>${f.pages} صفحة • ${sizeText(f.bytes.length)}</small></div></div>`).join('')}</div><p class="muted-note">الملف يُحفظ على هاتفك فقط، ولا يُرفع على Google Drive ولا على البرنامج.</p><div class="btn-row"><button type="button" class="btn btn-success" data-ds="download"><i class="fas fa-download"></i> حفظ على الهاتف</button>${can ? '<button type="button" class="btn btn-primary" data-ds="share"><i class="fas fa-share-nodes"></i> مشاركة</button>' : ''}</div></div>`;
      ready = files; $('[data-ds="download"]').focus();
    }
    const give = async (share) => {
      if (share) { try { await navigator.share({ files: ready }); } catch (e) { if (e.name !== 'AbortError') toast('تعذرت المشاركة. استخدم «حفظ على الهاتف»', 'error'); } return; }
      for (const f of ready) { const url = URL.createObjectURL(f), a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); await new Promise(r => setTimeout(r, 350)); }
      toast('تم الحفظ في ملفات الهاتف (التنزيلات)', 'success');
    };
    /* ---------------- قراءة النص ---------------- */
    async function read() {
      const on = pages.filter(p => p.use), out = []; let low = false; await wait(true, 'جارٍ تجهيز القراءة...');
      const say = (t) => { const s = $('.ds-wait span'); if (s) s.textContent = t; };
      try {
        const { readText } = await import('./ocr.js'), list2 = [];
        for (const p of on) { if (p.bytes) for (const b of await renderPdf(p.bytes, { maxSide: 2200 })) list2.push({ blob: b, quad: FULL(), turns: 0 }); else list2.push(p); }
        for (const [i, p] of list2.entries()) {
          const c = await renderPage({ ...p, mode: p.mode === 'original' && p.quad.flat().join() === FULL().flat().join() ? 'original' : 'gray' }, 2600), r = await readText(c, { english, onProgress: (s, x) => say(s === 'load' ? `تحميل أداة القراءة أول مرة... ${Math.round(x * 100)}%` : `قراءة صفحة ${i + 1} من ${list2.length}... ${Math.round(x * 100)}%`) });
          if (r.confidence < 65) low = true; out.push(r.text);
        }
      } catch (e) { await wait(false); console.warn('ocr', e); return toast(navigator.onLine ? `تعذرت القراءة: ${(e && e.message) || 'خطأ في أداة القراءة'}` : 'أول قراءة تحتاج إنترنت لتحميل الأداة', 'error'); }
      await wait(false); saved = true;
      el.innerHTML = `<div class="ds-head"><button type="button" class="icon-btn" data-ds="back" aria-label="رجوع"><i class="fas fa-arrow-right"></i></button><h3>النص</h3><button type="button" class="icon-btn" data-ds="close" aria-label="إغلاق"><i class="fas fa-times"></i></button></div><div class="ds-main ds-text">${low ? '<p class="fin-note warn">بعض الكلام غير واضح في الصورة. راجع النص، وجرّب تصويراً أقرب وبإضاءة أفضل.</p>' : '<p class="muted-note">راجع الأرقام والأسماء قبل استخدام النص. يمكنك التعديل هنا.</p>'}<textarea class="input-field" id="ds-out" dir="auto" aria-label="النص المقروء"></textarea></div><div class="ds-foot"><div class="btn-row"><button type="button" class="btn btn-success" data-ds="copy"><i class="fas fa-copy"></i> نسخ النص</button>${navigator.share ? '<button type="button" class="btn btn-outline" data-ds="share-text"><i class="fas fa-share-nodes"></i> مشاركة</button>' : ''}<button type="button" class="btn btn-outline" data-ds="save-text"><i class="fas fa-download"></i> حفظ ملف نصي</button></div></div>`;
      $('#ds-out').value = out.filter(Boolean).join('\n\n') || ''; if (!$('#ds-out').value) toast('لم أجد نصاً مقروءاً في الصورة', 'warning');
    }
    async function copy() { const a = $('#ds-out'); try { await navigator.clipboard.writeText(a.value); } catch (e) { a.select(); document.execCommand('copy'); } toast('تم نسخ النص', 'success'); }

    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ds]'); if (!b || busy || b.disabled) return; const i = +b.dataset.i, k = b.dataset.ds;
      if (k === 'split') { const p = pages[i]; wait(true, 'جارٍ فتح الصفحات...').then(() => unpack(p.bytes, p.name)).then(async (rows) => { await wait(false); pages.splice(i, 1, ...rows); list(); if (rows.length === 1 && rows[0].thumb) edit(rows[0]); }).catch(async (e) => { await wait(false); toast(e.message, 'error'); }); return; }
      if (k === 'back') return list(); if (k === 'close') return finish(null); if (k === 'download' || k === 'share') return give(k === 'share'); if (k === 'ocr') return read(); if (k === 'copy') return copy();
      if (k === 'share-text') return navigator.share({ text: $('#ds-out').value }).catch(() => {}); if (k === 'save-text') { ready = [new File(['\ufeff' + $('#ds-out').value], `${(file || 'نص').replace(/[\\/:*?"<>|]/g, '-')}.txt`, { type: 'text/plain' })]; return give(false); }
      if (k === 'cancel') leave(); else if (k === 'camera') camera(); else if (k === 'edit') edit(pages[i]).catch(x => { wait(false); toast(x.message, 'error'); list(); }); else if (k === 'save') save();
      else if (k === 'del') { pages.splice(i, 1); list(); } else if (k === 'up' || k === 'down') { const j = i + (k === 'up' ? -1 : 1); [pages[i], pages[j]] = [pages[j], pages[i]]; list(); }
    });
    el.addEventListener('change', (e) => { const t = e.target; if ('dsFile' in t.dataset) addFiles([...t.files], 'dsCam' in t.dataset); else if (t.dataset.dsUse !== undefined) { pages[+t.dataset.dsUse].use = t.checked; list(); } else if ('dsMerge' in t.dataset) merge = t.checked; else if ('dsUnit' in t.dataset) unit = t.value; else if ('dsEng' in t.dataset) english = t.checked; });
    el.addEventListener('input', (e) => { if ('dsName' in e.target.dataset) file = e.target.value; else if ('dsLimit' in e.target.dataset) limit = e.target.value; });
    list();
    if (initial) (async () => {
      await wait(true, 'جارٍ فتح المستند...');
      try { for (const f of initial) { if (f.mime === 'application/pdf') { pages.push(...await unpack(f.bytes, f.name)); } else await addImage(new Blob([f.bytes], { type: f.mime }), f.name); } } catch (e) { await wait(false); toast(e.message, 'error'); return finish(null); }
      await wait(false); list(); if (pages.length === 1 && pages[0].thumb) edit(pages[0]).catch(e => toast(e.message, 'error'));
    })();
    else if (start === 'camera') { const f = $('[data-ds-cam]'); if (f) f.click(); else camera(); }
    else if (start === 'files') { const f = $('[data-ds-file]:not([data-ds-cam])'); if (f) f.click(); }
  });
}
