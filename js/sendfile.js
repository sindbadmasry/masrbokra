/* =========================================================
   إرسال أي تقرير أو شيت: بطاقة واحدة بخيارات الصيغة والإرسال
   زر التصدير + data-send يفتحها بدل التنزيل، بنفس الملف الذي كان سيُنزَّل
   ========================================================= */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const size = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} ميجا` : `${Math.max(1, Math.round(n / 1024))} كيلو`;
let mailer = null;
/** القسم المالي يسجل الإرسال بالإيميل: { can(), send({ name, files }) } */
export const setMailer = (m) => { mailer = m; };

/** formats: [{ label, name, mime, bytes | make() }]. download(f) للتنزيل. mail: إرسال خاص بهذا الملف بدل العام */
export function sendCard({ formats, mail = null }) {
  const old = document.querySelector('.sf'); if (old) old.remove();
  const back = document.activeElement, el = document.createElement('div'), base = formats[0].name.replace(/\.\w+$/, ''); let at = 0, busy = false;
  el.className = 'sf'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'خيارات الإرسال');
  const close = () => { document.removeEventListener('keydown', key, true); el.remove(); if (back && back.isConnected) back.focus({ preventScroll: true }); };
  const key = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); } };
  const fileOf = (f) => new File([f.bytes], f.name, { type: f.mime });
  const save = (f) => { const url = URL.createObjectURL(fileOf(f)), a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); };
  const ready = async (f) => { if (!f.bytes) f.bytes = await f.make(); if (!f.bytes) throw new Error(`تعذر تجهيز ملف ${f.label} على هذا المتصفح`); return f; };
  let note = '', bad = false;
  const draw = () => {
    const f = formats[at], share = f.bytes && navigator.canShare && navigator.canShare({ files: [fileOf(f)] }), email = mail || (mailer && mailer.can());
    const row = (k, icon, color, title, sub) => `<button type="button" class="sf-opt" data-sf="${k}" ${busy || !f.bytes ? 'disabled' : ''}><i class="fa${icon === 'whatsapp' ? 'b' : 's'} fa-${icon}" style="background:${color}"></i><span><b>${title}</b><small>${sub}</small></span></button>`;
    el.innerHTML = `<div class="sf-card"><div class="sf-head"><h3>إرسال</h3><button type="button" class="icon-btn" data-sf="close" aria-label="إغلاق"><i class="fas fa-times"></i></button></div><p class="sf-name">${esc(base)}${f.bytes ? ` <small>${size(f.bytes.length)}</small>` : ''}</p>
      ${formats.length > 1 ? `<div class="fin-chips" role="group" aria-label="صيغة الملف">${formats.map((x, i) => `<button type="button" class="chip ${i === at ? 'on' : ''}" aria-pressed="${i === at}" data-sf="format" data-i="${i}" ${busy ? 'disabled' : ''}>${x.label}</button>`).join('')}</div>` : ''}
      ${email ? row('mail', 'envelope', '#2563eb', 'إيميل', 'اختر الجهة من كشف الإيميلات') : ''}
      ${share ? row('share', 'share-nodes', '#16a34a', 'واتساب وتطبيقات أخرى', 'يفتح قائمة المشاركة في جهازك') : row('wa', 'whatsapp', '#16a34a', 'واتساب', 'ينزل الملف ويفتح واتساب لترفقه بنفسك')}
      ${row('save', 'download', '#64748b', 'تنزيل على الجهاز', 'لإرساله لاحقاً')}
      <p class="sf-note ${bad ? 'bad' : ''}" role="status">${busy ? '<i class="fas fa-circle-notch fa-spin"></i> جارٍ تجهيز الملف...' : esc(note) || 'راجع المستلم قبل الإرسال. بعض الملفات فيها أسماء وأرقام هواتف.'}</p></div>`;
  };
  const pick = async (i) => { at = i; note = ''; bad = false; if (!formats[i].bytes) { busy = true; draw(); try { await ready(formats[i]); } catch (e) { note = e.message; bad = true; } busy = false; } if (el.isConnected) { draw(); const c = el.querySelector(`[data-sf="format"][data-i="${i}"]`); if (c) c.focus(); } };
  el.addEventListener('click', async (e) => {
    if (e.target === el) return close(); const b = e.target.closest('[data-sf]'); if (!b || b.disabled) return; const k = b.dataset.sf, f = formats[at];
    if (k === 'close') close(); else if (k === 'format') pick(+b.dataset.i);
    else if (k === 'save') { save(f); close(); } else if (k === 'wa') { save(f); window.open('https://web.whatsapp.com/', '_blank', 'noopener'); close(); }
    else if (k === 'share') { try { await navigator.share({ files: [fileOf(f)], title: base }); close(); } catch (x) { if (x.name !== 'AbortError') { note = 'تعذرت المشاركة. نزّل الملف وأرسله من التطبيق'; bad = true; draw(); } } }
    else if (k === 'mail') { close(); if (mail) return mail(); mailer.send({ name: base, files: async () => { const out = []; for (const x of formats) { try { await ready(x); out.push({ name: x.name, mime: x.mime, bytes: x.bytes }); } catch (err) { /* صيغة غير متاحة */ } } return out; } }); }
  });
  document.addEventListener('keydown', key, true); document.body.appendChild(el); pick(0).then(() => { const o = el.querySelector('.sf-opt'); if (o) o.focus(); });
}
