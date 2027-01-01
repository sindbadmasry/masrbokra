/* =========================================================
   تقسيم الصفحة قبل القراءة: المحرك يقرأ بعرض الصفحة فيخلط أعمدة الجدول
   هنا تُكتشف خطوط الجدول (ولو مائلة أو منحنية مع ثني الورقة) وتُقرأ كل خانة وحدها بميلها
   دوال خالصة على صورة رمادية { data: Uint8Array, width, height }، مغطاة بالاختبارات
   ========================================================= */
const INK = 150;

/** قناع الحبر بنصف الأبعاد: أي نقطة داكنة في المربع، فتُسد فجوات الخطوط الرفيعة */
function inkMap(g) {
  const W = g.width >> 1, H = g.height >> 1, m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * 2 * g.width + x * 2; m[y * W + x] = g.data[o] < INK || g.data[o + 1] < INK || g.data[o + g.width] < INK || g.data[o + g.width + 1] < INK ? 1 : 0; }
  return { m, W, H };
}
/** الأشكال المتصلة: lab رقم الشكل لكل نقطة، وlist حدود كل شكل */
function parts(on, W, H, eight) {
  const lab = new Int32Array(W * H), list = [null], stack = new Int32Array(W * H);
  for (let i = 0; i < lab.length; i++) {
    if (!on[i] || lab[i]) continue;
    const n = list.length, p = { n, x0: W, y0: H, x1: 0, y1: 0, size: 0 }; let top = 0; stack[top++] = i; lab[i] = n;
    while (top) {
      const q = stack[--top], x = q % W, y = (q / W) | 0; p.size++; if (x < p.x0) p.x0 = x; if (x >= p.x1) p.x1 = x + 1; if (y < p.y0) p.y0 = y; if (y >= p.y1) p.y1 = y + 1;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!eight && dx && dy) continue; const X = x + dx, Y = y + dy, k = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && on[k] && !lab[k]) { lab[k] = n; stack[top++] = k; } }
    }
    list.push(p);
  }
  return { lab, list };
}
const mid = (a, q = 0.5) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : 0;
const wide = (p) => p.x1 - p.x0, tall = (p) => p.y1 - p.y0;
const isText = (p, th) => tall(p) < th * 6.5 && wide(p) < th * 16;

/** حافة الخانة بعد تجاهل الحروف الملتصقة بالخط: وسيط الحواف المجاورة */
function smooth(edge, r, far) {
  const out = new Float32Array(edge.length), step = 4, keys = []; for (let i = 0; i < edge.length; i += step) keys.push(i);
  for (const i of keys) { const near = []; for (let j = Math.max(0, i - r); j <= Math.min(edge.length - 1, i + r); j += 3) if (edge[j] >= 0) near.push(edge[j]); const v = near.length ? mid(near, far) : -1; for (let j = i; j < Math.min(edge.length, i + step); j++) out[j] = v; }
  return out;
}

/** ميل السطور (ظل الزاوية): الميل الذي تتجمع عنده النقاط في سطور واضحة */
export function slopeOf(pts, max = 0.24) {
  if (pts.length < 40) return 0; const step = Math.max(1, Math.floor(pts.length / 6000)), xs = pts.filter((_, i) => i % step === 0); let best = -1, at = 0;
  const score = (t) => { const h = new Map(); for (const [x, y] of xs) { const k = Math.round(y - t * x); h.set(k, (h.get(k) || 0) + 1); } let s = 0; for (const v of h.values()) s += v * v; return s * (1 - Math.abs(t) * 0.15); };
  for (let t = -max; t <= max + 1e-9; t += 0.02) { const s = score(t); if (s > best) { best = s; at = t; } } const c = at; for (let t = c - 0.016; t <= c + 0.017; t += 0.004) { const s = score(t); if (s > best) { best = s; at = t; } }
  return Math.abs(at) < 0.004 ? 0 : at;
}

/** هل السطور رأسية؟ أي أن الورقة صُوِّرت بالجنب */
export function isSideways(gray) {
  const { m, W, H } = inkMap(gray), { lab, list } = parts(m, W, H, true), th = mid(list.slice(1).filter(p => p.size > 8).map(p => Math.min(wide(p), tall(p)))) || 8, T = Math.max(48, th * 14) | 0; let across = 0, down = 0;
  const ok = list.map(p => p && p.size > 4 && Math.max(wide(p), tall(p)) < th * 16);
  for (let ty = 0; ty + T <= H; ty += T) for (let tx = 0; tx + T <= W; tx += T) {
    const r = new Float32Array(T), c = new Float32Array(T); let n = 0; for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (ok[lab[(ty + y) * W + tx + x]]) { r[y]++; c[x]++; n++; }
    if (n < T * T * 0.03 || n > T * T * 0.5) continue; const v = (a) => a.reduce((s, q) => s + (q - n / T) ** 2, 0) / n; across += v(r); down += v(c);
  }
  return down > across * 1.15;
}

/** الكتل النصية خارج الجدول: كلمات متجاورة أفقياً ورأسياً */
function blocks(ps, th) {
  const up = ps.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, s = ps.map((p, i) => i).sort((a, b) => ps[a].x0 - ps[b].x0), reach = Math.max(0, ...ps.map(wide));
  for (let a = 0; a < s.length; a++) for (let b = a + 1; b < s.length; b++) { const p = ps[s[a]], q = ps[s[b]]; if (q.x0 - p.x0 > reach + th * 2.2) break; const dx = q.x0 - p.x1, dy = Math.max(p.y0, q.y0) - Math.min(p.y1, q.y1); if ((dx < th * 2.2 && dy < 0) || (dx < 0 && dy < th * 0.8)) up[root(s[a])] = root(s[b]); }
  const out = new Map(); ps.forEach((p, i) => { const r = root(i); if (!out.has(r)) out.set(r, []); out.get(r).push(p); }); return [...out.values()];
}

/**
 * خانات الجدول والكتل التي حوله بترتيب القراءة العربي، أو null لو لا يوجد جدول واضح.
 * كل خانة: { x, y, w, h مكانها في الصفحة، وdata, width, height صورتها الرمادية بسطور مفرودة، وletter ارتفاع الحروف، وrows أعلى وأسفل كل سطر }
 */
export function splitPage(gray) {
  const { m, W, H } = inkMap(gray), ink = parts(m, W, H, true), big = Math.min(W, H) * 0.22;
  const grid = new Set(ink.list.filter(p => p && Math.max(wide(p), tall(p)) > big && p.size < wide(p) * tall(p) * 0.3 || (p && Math.max(wide(p), tall(p)) > big && Math.min(wide(p), tall(p)) < big * 0.2)).map(p => p.n));
  if (!grid.size) return null;
  // قطعة من خط الجدول منفصلة من طرفيها بانقطاع صغير
  const byGrid = (x, y) => { for (let b = -4; b <= 4; b++) for (let c = -4; c <= 4; c++) { const X = x + c, Y = y + b; if (X >= 0 && Y >= 0 && X < W && Y < H && grid.has(ink.lab[Y * W + X])) return true; } return false; };
  const bits = ink.list.filter(p => p && !grid.has(p.n) && Math.max(wide(p), tall(p)) > 14 && Math.max(wide(p), tall(p)) > Math.min(wide(p), tall(p)) * 4).filter(p => { const v = tall(p) > wide(p), ends = [0, 1].map(e => { for (let k = 0; k < (v ? wide(p) : tall(p)); k++) { const x = v ? p.x0 + k : e ? p.x1 - 1 : p.x0, y = v ? (e ? p.y1 - 1 : p.y0) : p.y0 + k; if (ink.lab[y * W + x] === p.n) return byGrid(x, y); } return false; }); return ends[0] && ends[1]; }); bits.forEach(p => grid.add(p.n));
  // الخطوط تُسمَّك قليلاً: انقطاع صغير في الطباعة لا يدمج خانتين
  const free = new Uint8Array(W * H).fill(1), fat = 3; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid.has(ink.lab[y * W + x])) for (let b = Math.max(0, y - fat); b <= Math.min(H - 1, y + fat); b++) free.fill(0, b * W + Math.max(0, x - fat), b * W + Math.min(W, x + fat + 1));
  const letters = ink.list.filter(p => p && !grid.has(p.n) && p.size > 1), th = mid(letters.filter(p => p.size > 10 && tall(p) < big * 0.3).map(tall)) || 8;
  const area = parts(free, W, H, false), out = [], cells = [];
  const inside = new Map(); for (const p of letters) { let k = 0; for (let y = p.y0; y < p.y1 && !k; y++) for (let x = p.x0; x < p.x1 && !k; x++) if (ink.lab[y * W + x] === p.n) k = area.lab[y * W + x]; if (!inside.has(k)) inside.set(k, []); inside.get(k).push(p); }
  for (const a of area.list) {
    if (!a || a.size < W * H * 0.002 || tall(a) < th * 1.4 || wide(a) < th * 2) continue;
    let mine = (inside.get(a.n) || []).filter(p => isText(p, th)); const bar = (p) => tall(p) > wide(p) * 4 && tall(p) > th * 2.4; if (mine.filter(bar).length > 8) mine = mine.filter(p => !bar(p)); const open = a.y0 === 0 || a.y1 === H; if (!mine.length) continue;
    if (!open && a.size > wide(a) * tall(a) * 0.6 && !(wide(a) > W * 0.9 && tall(a) > H * 0.6)) {
      const w = wide(a), h = tall(a), L = new Int32Array(h).fill(-1), R = new Int32Array(h).fill(-1), T = new Int32Array(w).fill(-1), B = new Int32Array(w).fill(-1);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (area.lab[(a.y0 + y) * W + a.x0 + x] === a.n) { if (L[y] < 0) L[y] = x; R[y] = x; if (T[x] < 0) T[x] = y; B[x] = y; }
      const r = Math.round(th * 5); cells.push({ a, th, x0: a.x0, y0: a.y0, w, h, L: smooth(L, r, 0.3), R: smooth(R, r, 0.7), T: smooth(T, r, 0.3), B: smooth(B, r, 0.7), mine });
    } else for (const b of blocks(mine, th)) {
      // الباركود وحواف المكتب والبقع ليست كلاماً
      const size = b.reduce((s, p) => s + p.size, 0), bars = b.filter(p => tall(p) > wide(p) * 5 && tall(p) > th * 1.8).length; if (size < th * th * 1.2 || b.length < 3 || bars > b.length * 0.5) continue;
      const x0 = Math.min(...b.map(p => p.x0)), y0 = Math.min(...b.map(p => p.y0)); out.push({ x0, y0, w: Math.max(...b.map(p => p.x1)) - x0, h: Math.max(...b.map(p => p.y1)) - y0, only: new Set(b.map(p => p.n)), mine: b });
    }
  }
  if (!cells.length) return null;
  return order([...cells, ...out].map(c => cut(gray, c, ink, W)).filter(Boolean));
}

/**
 * مسارات السطور داخل خانة: كل سطر { at(x) منتصفه عند x }. الورقة المثنية سطورها مقوسة،
 * فتُقسم الخانة شرائح رأسية وتُوصل قمم الحبر المتقاربة بين الشرائح
 */
function tracks(ps, w, h, slope, th, isInk) {
  const sw = Math.max(12, Math.round(th * 4)), hop = Math.max(6, sw >> 1), lines = [], off = Math.ceil(Math.abs(slope) * w) + 2, N = h + off * 2;
  for (let s = 0, x0 = 0; x0 < w; x0 += hop, s++) {
    const prof = new Float32Array(N), cx = x0 + sw / 2; for (let x = x0; x < Math.min(w, x0 + sw); x++) { const d = off - Math.round(slope * x); for (let y = 0; y < h; y++) if (isInk(x, y)) prof[y + d]++; }
    const r = Math.max(1, Math.round(th * 0.32)); let p = prof; for (let n = 0; n < 2; n++) { const q = new Float32Array(N); let t = 0; for (let y = -r; y < N; y++) { t += (p[y + r] || 0) - (p[y - r - 1] || 0); if (y >= 0) q[y] = t / (2 * r + 1); } p = q; }
    const peaks = []; for (let y = 1; y < N - 1; y++) if (p[y] > sw * 0.06 && p[y] >= p[y - 1] && p[y] > p[y + 1]) peaks.push([y, p[y]]); peaks.sort((a, b) => b[1] - a[1]);
    const keep = []; for (const k of peaks) if (keep.every(o => Math.abs(o[0] - k[0]) > th * 0.95)) keep.push(k);
    const live = lines.filter(l => s - l.s < 9), used = new Set(), pairs = [];
    for (const [y, v] of keep) for (const l of live) { const g = s - l.s, last = l.pts.slice(-4), lean = last.length > 2 ? (last[last.length - 1][1] - last[0][1]) / (last.length - 1) : 0, d = Math.abs(y - (l.pts[l.pts.length - 1][1] + Math.max(-th * 0.25, Math.min(th * 0.25, lean)) * Math.min(3, g))); if (d < th * (0.55 + 0.06 * g)) pairs.push([d + g, y, v, l]); }
    pairs.sort((a, b) => a[0] - b[0]); const done = new Set(); for (const [, y, v, l] of pairs) { if (used.has(l) || done.has(y)) continue; used.add(l); done.add(y); l.pts.push([cx, y, v]); l.s = s; l.v += v; }
    for (const [y, v] of keep) if (!done.has(y)) lines.push({ pts: [[cx, y, v]], s, v });
  }
  return lines.map(l => {
    const raw = l.pts, pts = raw.map((p, i) => { let a = 0, b = 0; for (let j = Math.max(0, i - 2); j <= Math.min(raw.length - 1, i + 2); j++) { a += raw[j][1] * raw[j][2]; b += raw[j][2]; } return [p[0], a / b]; });
    const at = (x) => { let k = 0; while (k < pts.length - 2 && pts[k + 1][0] < x) k++; const a = pts[k], b = pts[k + 1]; const y = !b ? a[1] : x <= a[0] && !k ? a[1] : x >= b[0] && k === pts.length - 2 ? b[1] : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); return y - off + slope * x; };
    return { at, x0: pts[0][0] - sw / 2, x1: pts[pts.length - 1][0] + sw / 2, v: l.v };
  });
}

/** صورة الخانة وحدها، بعد فرد كل سطر وترتيب السطور تحت بعضها */
function cut(gray, c, ink, W) {
  const real = c.mine.filter(p => p.size > 10), th = mid(real.map(tall)); if (!real.length) return null; const own = new Map(c.mine.map(p => [p.n, -1])), id = (x, y) => ink.lab[(c.y0 + y) * W + c.x0 + x], pts = [];
  for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (own.has(id(x, y))) pts.push([x, y]);
  // حروف ملتصقة بخط الجدول: داخل حدود الخانة لكنها من شكل الخط نفسه
  const edge = (x, y) => !c.only && x > c.L[y] - 2 && x < c.R[y] + 2 && y > c.T[x] - 2 && y < c.B[x] + 2;
  const glued = (x, y) => { const n = id(x, y); return n && !own.has(n) && edge(x, y); };
  const slope = slopeOf(pts), lines = tracks(real, c.w, c.h, slope, th, (x, y) => own.has(id(x, y)) || glued(x, y)); if (!lines.length) return null;
  const rows = lines.map(() => ({ up: 0, down: 0, ids: new Set(), size: 0 }));
  for (const p of c.mine) { const x = (p.x0 + p.x1) / 2 - c.x0, y = (p.y0 + p.y1) / 2 - c.y0; let k = -1, best = th * 2.2; lines.forEach((l, i) => { const out = Math.max(0, l.x0 - x, x - l.x1), d = Math.abs(l.at(x) - y) + out * 0.3; if (d < best) { best = d; k = i; } }); if (k < 0) continue; const r = rows[k], m = lines[k].at(x); r.ids.add(p.n); r.size += p.size; if (p.size > 3) { r.up = Math.max(r.up, m - (p.y0 - c.y0)); r.down = Math.max(r.down, p.y1 - c.y0 - m); } }
  // شكل يلمس سطرين يُقسم بينهما، والملتصق بالخط يتبع أقرب سطر
  const shared = new Set(c.mine.filter(p => tall(p) > th * 2.6).map(p => p.n)); for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (glued(x, y)) { let k = -1, best = th; lines.forEach((l, i) => { const d = Math.abs(l.at(x) - y) + Math.max(0, l.x0 - x, x - l.x1); if (d < best) { best = d; k = i; } }); if (k >= 0) rows[k].size++; }
  const list = lines.map((l, i) => ({ l, r: rows[i], y: l.at((l.x0 + l.x1) / 2) - slope * ((l.x0 + l.x1) / 2) })).filter(z => z.r.size > th * th * 0.25).sort((a, b) => a.y - b.y); if (!list.length) return null;
  const gap = Math.round(th * 1.1), cap = th * 2, width = c.w * 2; let height = gap; for (const z of list) { z.up = Math.ceil(Math.min(cap, Math.max(th * 0.8, z.r.up)) + 1); z.down = Math.ceil(Math.min(cap, Math.max(th * 0.8, z.r.down)) + 1); z.top = height; height += z.up + z.down + gap; }
  const data = new Uint8Array(width * height * 2).fill(255);
  for (const z of list) for (let X = 0; X < width; X++) {
    const x = X >> 1, m = z.l.at(x); for (let Y = 0; Y < (z.up + z.down) * 2; Y++) {
      const sy = (m - z.up) * 2 + Y, a = Math.floor(sy), f = sy - a, y = a >> 1; if (y < 0 || y >= c.h - 1) continue; const n = id(x, y), n2 = id(x, (a + 1) >> 1);
      if (shared.has(n) ? Math.abs(y - m) > th * 1.15 : !z.r.ids.has(n) && !z.r.ids.has(n2) && !(glued(x, y) && Math.abs(y - m) < th * 1.15)) continue;
      const o = (c.y0 * 2 + a) * gray.width + c.x0 * 2 + X; data[(z.top * 2 + Y) * width + X] = gray.data[o] * (1 - f) + gray.data[o + gray.width] * f;
    }
  }
  return { rows: list.map(z => [z.top * 2, (z.top + z.up + z.down) * 2]), x: c.x0 * 2, y: c.y0 * 2, w: c.w * 2, h: c.h * 2, width, height: height * 2, data, slope, letter: th * 2, cell: !c.only };
}
/** صفوف من أعلى لأسفل، وكل صف من اليمين لليسار */
function order(list) {
  const rows = []; list.sort((a, b) => a.y - b.y);
  for (const c of list) { const r = rows.find(z => z.some(o => o.cell === c.cell && Math.min(o.y + o.h, c.y + c.h) - Math.max(o.y, c.y) > Math.min(o.h, c.h) * 0.5)); if (r) r.push(c); else rows.push([c]); }
  return rows.flatMap((r, i) => r.map(c => ({ ...c, row: i })).sort((a, b) => b.x + b.w / 2 - a.x - a.w / 2));
}
