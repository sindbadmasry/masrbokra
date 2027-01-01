/* =========================================================
   معالجة صورة المستند (دوال خالصة على بكسلات، مغطاة بالاختبارات)
   تحديد حواف الورقة، تعديل الميل، تبييض الخلفية، وتوضيح الكتابة والصور
   الصورة: { data: Uint8ClampedArray RGBA, width, height }
   ========================================================= */
const image = (width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height });
const lum = (d, i) => (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;

export function resize(img, w, h) {
  const out = image(w, h), fx = img.width / w, fy = img.height / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // متوسط المربع عند التصغير: يمنع التشويش في تحديد الحواف
    const x0 = Math.floor(x * fx), y0 = Math.floor(y * fy), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx)), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy)), sx = Math.max(1, (x1 - x0) >> 2), sy = Math.max(1, (y1 - y0) >> 2);
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < y1 && yy < img.height; yy += sy) for (let xx = x0; xx < x1 && xx < img.width; xx += sx) { const i = (yy * img.width + xx) * 4; r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++; }
    const o = (y * w + x) * 4; out.data[o] = r / n; out.data[o + 1] = g / n; out.data[o + 2] = b / n; out.data[o + 3] = 255;
  }
  return out;
}

/* ---------------- حواف الورقة ---------------- */
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
export const area = (q) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0) / 2);
function hull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => { const h = []; for (const p of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(pts), ...half([...pts].reverse())];
}
/** أعلى يسار، أعلى يمين، أسفل يمين، أسفل يسار */
export function orderCorners(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const a = [...q].sort((p, r) => Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(r[1] - cy, r[0] - cx));
  const k = a.reduce((m, p, i) => p[0] + p[1] < a[m][0] + a[m][1] ? i : m, 0);
  return [0, 1, 2, 3].map(i => a[(k + i) % 4]);
}
/** أكبر رباعي داخل المضلع: يحذف أقل النقاط أثراً حتى تبقى أربع */
function toQuad(h) {
  const p = [...h];
  while (p.length > 4) { let m = 0, best = Infinity; for (let i = 0; i < p.length; i++) { const a = area([p[(i + p.length - 1) % p.length], p[i], p[(i + 1) % p.length]]); if (a < best) { best = a; m = i; } } p.splice(m, 1); }
  return p.length === 4 ? p : null;
}

function otsu(g) {
  const hist = new Float64Array(256); for (const v of g) hist[v]++;
  let sum = 0, wB = 0, sB = 0, best = 0, at = 128; for (let i = 0; i < 256; i++) sum += i * hist[i];
  for (let t = 0; t < 256; t++) { wB += hist[t]; const wF = g.length - wB; if (!wB || !wF) continue; sB += t * hist[t]; const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > best) { best = v; at = t; } }
  return at;
}
/** تنعيم صندوقي مرتين (يقارب جاوس) لقناة واحدة */
function blur(src, W, H, r) {
  let a = Float32Array.from(src), b = new Float32Array(a.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) { let s = 0; const o = y * W; for (let x = -r; x <= r; x++) s += a[o + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { b[o + x] = s / (2 * r + 1); s += a[o + Math.min(W - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { a[y * W + x] = s / (2 * r + 1); s += b[Math.min(H - 1, y + r + 1) * W + x] - b[Math.max(0, y - r) * W + x]; } }
  }
  return a;
}
/** أقوى ميل بين القنوات الثلاث، باتجاهه */
function gradients(d, W, H, r) {
  const N = W * H, gx = new Float32Array(N), gy = new Float32Array(N), mag = new Float32Array(N);
  for (let n = 0; n < 3; n++) { const c = new Uint8Array(N); for (let i = 0; i < N; i++) c[i] = d[i * 4 + n]; const b = blur(c, W, H, r); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, X = b[i + 1] - b[i - 1] + (b[i - W + 1] - b[i - W - 1] + b[i + W + 1] - b[i + W - 1]) / 2, Y = b[i + W] - b[i - W] + (b[i + W - 1] - b[i - W - 1] + b[i + W + 1] - b[i - W + 1]) / 2, m = Math.hypot(X, Y); if (m > mag[i]) { mag[i] = m; gx[i] = X; gy[i] = Y; } } }
  return { gx, gy, mag };
}
const meet = (a, b) => { const k = a[0] * b[1] - a[1] * b[0]; return Math.abs(k) < 1e-6 ? null : [(a[2] * b[1] - a[1] * b[2]) / k, (a[0] * b[2] - a[2] * b[0]) / k]; }; // nx·x + ny·y = r
const lineOf = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l, (dy * p[0] - dx * p[1]) / l]; };

/** أوضح الخطوط المستقيمة (Hough بوزن واتجاه الحافة) */
function houghLines(g, W, H, floor) {
  const A = 180, R = Math.ceil(Math.hypot(W, H)), acc = new Float32Array(A * (2 * R + 1)), cos = [], sin = []; for (let a = 0; a < A; a++) { cos.push(Math.cos(a * Math.PI / A)); sin.push(Math.sin(a * Math.PI / A)); }
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const i = y * W + x, m = g.mag[i]; if (m < floor) continue;
    // قمة الحافة فقط
    const c = Math.abs(g.gx[i]) > Math.abs(g.gy[i]) ? 1 : W; if (m < g.mag[i - c] || m < g.mag[i + c]) continue;
    const at = Math.round(Math.atan2(g.gy[i], g.gx[i]) * A / Math.PI), w = Math.min(1, m / (floor * 3)) ** 0.5;
    for (let k = -4; k <= 4; k++) { const a = ((at + k) % A + A) % A; acc[a * (2 * R + 1) + Math.round(x * cos[a] + y * sin[a]) + R] += w; }
  }
  const out = [], V = 2 * R + 1;
  for (let n = 0; n < 26; n++) {
    let m = 0, p = -1; for (let i = 0; i < acc.length; i++) if (acc[i] > m) { m = acc[i]; p = i; }
    if (p < 0 || m < Math.min(W, H) * 0.16) break;
    const a = (p / V) | 0, r = p % V - R; out.push({ n: [cos[a], sin[a], r], a, m });
    for (let da = -6; da <= 6; da++) { let aa = a + da, flip = 1; if (aa < 0) { aa += A; flip = -1; } else if (aa >= A) { aa -= A; flip = -1; } for (let dr = -7; dr <= 7; dr++) { const q = r * flip + dr + R; if (q >= 0 && q < V) acc[aa * V + q] = 0; } }
  }
  return out;
}

/** ما مدى مطابقة الرباعي لورقة: حافة متصلة على كل ضلع، بداخل أفتح من خارجه */
function judge(q, g, lum2, W, H, floor) {
  const aq = area(q) / (W * H); if (aq < 0.1 || aq > 1.05) return 0;
  let worst = 1, sum = 0, inside = 0, off = 0; const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  for (let s = 0; s < 4; s++) {
    const p = q[s], n = q[(s + 1) % 4], prev = q[(s + 3) % 4], l = Math.hypot(n[0] - p[0], n[1] - p[1]); if (l < Math.min(W, H) * 0.2) return 0;
    const ang = Math.abs(((n[0] - p[0]) * (prev[0] - p[0]) + (n[1] - p[1]) * (prev[1] - p[1])) / (l * (Math.hypot(prev[0] - p[0], prev[1] - p[1]) || 1))); if (ang > 0.62) return 0;
    let nx = (n[1] - p[1]) / l, ny = -(n[0] - p[0]) / l; if ((cx - p[0]) * nx + (cy - p[1]) * ny < 0) { nx = -nx; ny = -ny; } // للداخل
    const K = 44; let hit = 0, seen = 0, lit = 0;
    for (let k = 1; k < K; k++) {
      const x = p[0] + (n[0] - p[0]) * k / K, y = p[1] + (n[1] - p[1]) * k / K; if (x < 2 || y < 2 || x > W - 3 || y > H - 3) continue; seen++;
      let m = 0; for (let t = -2; t <= 2; t++) { const i = Math.round(y + ny * t) * W + Math.round(x + nx * t); if (i < 0 || i >= W * H) continue; const dir = Math.abs(g.gx[i] * nx + g.gy[i] * ny); if (dir > m && dir > g.mag[i] * 0.8) m = dir; }
      if (m > floor) hit += Math.min(1, 0.55 + m / (floor * 7));
      const a = Math.round(y + ny * 5) * W + Math.round(x + nx * 5), b = Math.round(y - ny * 5) * W + Math.round(x - nx * 5); if (lum2[a] !== undefined && lum2[b] !== undefined) lit += Math.sign(lum2[a] - lum2[b] > 2 ? 1 : lum2[a] - lum2[b] < -2 ? -1 : 0);
    }
    // ضلع خارج الصورة: يُقبل واحد فقط
    if (seen < K * 0.3) { off++; sum += 0.35; worst = Math.min(worst, 0.35); continue; }
    const r = hit / seen; worst = Math.min(worst, r); sum += r; inside += lit / seen;
  }
  if (off > 1) return 0;
  return (0.45 * worst + 0.55 * sum / 4) * (0.8 + 0.2 * Math.max(-1, Math.min(1, inside / 3))) * (0.62 + 0.38 * Math.min(1, Math.sqrt(aq / 0.55)));
}

/** ضبط الأضلاع على الصورة الأدق: أقوى حافة قرب كل ضلع، ثم خط يتجاهل الشواذ */
function refine(q, img) {
  const k = Math.min(1, 1100 / Math.max(img.width, img.height)), W = Math.round(img.width * k), H = Math.round(img.height * k), s = k === 1 ? img : resize(img, W, H), g = gradients(s.data, W, H, 1), P = q.map(([x, y]) => [x * W, y * H]), reach = Math.max(W, H) * 0.014;
  const cx = P.reduce((a, p) => a + p[0], 0) / 4, cy = P.reduce((a, p) => a + p[1], 0) / 4;
  const sides = P.map((p, i) => {
    const n = P[(i + 1) % 4], l = Math.hypot(n[0] - p[0], n[1] - p[1]); let nx = (n[1] - p[1]) / l, ny = -(n[0] - p[0]) / l; if ((cx - p[0]) * nx + (cy - p[1]) * ny < 0) { nx = -nx; ny = -ny; } const pts = [];
    for (let j = 3; j < 77; j++) {
      const x = p[0] + (n[0] - p[0]) * j / 80, y = p[1] + (n[1] - p[1]) * j / 80; let best = 0, at = 0; const prof = [];
      for (let t = -reach; t <= reach; t += 0.5) { const X = Math.round(x + nx * t), Y = Math.round(y + ny * t); if (X < 1 || Y < 1 || X >= W - 1 || Y >= H - 1) { prof.push(0); continue; } const o = Y * W + X, m = Math.abs(g.gx[o] * nx + g.gy[o] * ny) * (1 - 0.35 * Math.abs(t) / reach); prof.push(m); if (m > best) { best = m; at = t; } }
      if (best > 5) pts.push([x + nx * at, y + ny * at, best]);
    }
    if (pts.length < 20) return lineOf(p, n);
    let top = null; // RANSAC ثم أقل مربعات
    for (let a = 0; a < pts.length; a += 3) for (let b = a + 18; b < pts.length; b += 5) { const L = lineOf(pts[a], pts[b]); let c = 0; for (const z of pts) if (Math.abs(L[0] * z[0] + L[1] * z[1] - L[2]) < 1.6) c++; if (!top || c > top.c) top = { c, L }; }
    if (!top || top.c < pts.length * 0.35) return lineOf(p, n);
    const on = pts.filter(z => Math.abs(top.L[0] * z[0] + top.L[1] * z[1] - top.L[2]) < 1.8), mx = on.reduce((a, z) => a + z[0], 0) / on.length, my = on.reduce((a, z) => a + z[1], 0) / on.length; let xx = 0, xy = 0, yy = 0; on.forEach(z => { xx += (z[0] - mx) ** 2; yy += (z[1] - my) ** 2; xy += (z[0] - mx) * (z[1] - my); });
    const th = Math.atan2(2 * xy, xx - yy) / 2, a = -Math.sin(th), b = Math.cos(th); return [a, b, a * mx + b * my];
  });
  const r = sides.map((L, i) => meet(sides[(i + 3) % 4], L)); if (r.some((p, i) => !p || Math.hypot(p[0] - P[i][0], p[1] - P[i][1]) > reach * 3.2)) return q;
  return r.map(([x, y]) => [x / W, y / H]);
}

/** كل الرباعيات الممكنة من مساحات الورقة: أفتح، أقل لوناً، أو ناعمة محاطة بحافة */
function regions(d, g, W, H) {
  const N = W * H, L = new Uint8Array(N), c = new Uint8Array(N), out = [];
  for (let i = 0; i < N; i++) { const o = i * 4, mx = Math.max(d[o], d[o + 1], d[o + 2]), s = mx ? (mx - Math.min(d[o], d[o + 1], d[o + 2])) / mx : 0; L[i] = lum(d, o); c[i] = mx < 30 ? 0 : 255 * (1 - s); }
  const a = otsu(L), b = otsu(c), e = g.mag, masks = [...[0, 18, -14, 34].map(t => i => L[i] > a + t), ...[0, 14, -14].map(t => i => c[i] > b + t), i => c[i] > b && L[i] > a * 0.55, ...[6, 11, 20, 34].map(t => i => e[i] <= t)];
  masks.forEach((on, kind) => {
    const lab = new Uint8Array(N), stack = [], grow = kind > 7 ? 2 : 0;
    for (let i = 0; i < N; i++) {
      if (lab[i] || !on(i)) continue;
      lab[i] = 1; stack.push(i); const min = new Int32Array(H).fill(W), max = new Int32Array(H).fill(-1); let size = 0;
      while (stack.length) { const q = stack.pop(), x = q % W, y = (q / W) | 0; size++; if (x < min[y]) min[y] = x; if (x > max[y]) max[y] = x; if (x && !lab[q - 1] && on(q - 1)) { lab[q - 1] = 1; stack.push(q - 1); } if (x < W - 1 && !lab[q + 1] && on(q + 1)) { lab[q + 1] = 1; stack.push(q + 1); } if (y && !lab[q - W] && on(q - W)) { lab[q - W] = 1; stack.push(q - W); } if (y < H - 1 && !lab[q + W] && on(q + W)) { lab[q + W] = 1; stack.push(q + W); } }
      if (size < N * 0.08) continue;
      const pts = []; for (let y = 0; y < H; y++) if (max[y] >= 0) pts.push([min[y] - grow, y - grow], [max[y] + 1 + grow, y - grow], [min[y] - grow, y + 1 + grow], [max[y] + 1 + grow, y + 1 + grow]);
      const h = hull(pts), q = toQuad(h); if (q && area(q) / area(h) > 0.86) out.push(orderCorners(q));
    }
  });
  return out;
}

/**
 * أركان الورقة بنسب 0..1، أو null إن لم تظهر ورقة واضحة.
 * مرشحون من المساحات ومن تقاطع الخطوط، ويفوز الأقوى حافةً على أضلاعه الأربعة، ثم تُضبط أضلاعه بدقة.
 * fast للكاميرا الحية: بلا ضبط نهائي
 */
export function detectPaper(img, { fast = false } = {}) {
  const k = (fast ? 260 : 340) / Math.max(img.width, img.height), W = Math.max(8, Math.round(img.width * k)), H = Math.max(8, Math.round(img.height * k)), d = resize(img, W, H).data, N = W * H, g = gradients(d, W, H, 1);
  const lumi = new Float32Array(N); for (let i = 0; i < N; i++) lumi[i] = lum(d, i * 4); const soft = blur(lumi, W, H, 2);
  const s = Float32Array.from(g.mag).sort(), floor = Math.max(7, Math.min(26, s[Math.floor(N * 0.72)] * 1.25)), cands = regions(d, g, W, H);
  const lines = houghLines(g, W, H, Math.max(6, floor * 0.8)), pairs = [];
  for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) { const A = lines[a], B = lines[b]; let da = Math.abs(A.a - B.a); const flip = da > 90; if (flip) da = 180 - da; if (da > 24) continue; const gap = Math.abs(A.n[2] - (flip ? -1 : 1) * B.n[2]); if (gap < Math.min(W, H) * 0.25) continue; pairs.push([A, B, A.m + B.m]); }
  pairs.sort((a, b) => b[2] - a[2]); const P = pairs.slice(0, 46);
  for (let a = 0; a < P.length; a++) for (let b = a + 1; b < P.length; b++) {
    const [p, q] = [P[a], P[b]]; let da = Math.abs(p[0].a - q[0].a); if (da > 90) da = 180 - da; if (da < 52) continue;
    const c = [meet(p[0].n, q[0].n), meet(p[0].n, q[1].n), meet(p[1].n, q[1].n), meet(p[1].n, q[0].n)]; if (c.some(x => !x || x[0] < -W * 0.12 || y(x) || x[0] > W * 1.12)) continue; cands.push(orderCorners(c));
  }
  function y(x) { return x[1] < -H * 0.12 || x[1] > H * 1.12; }
  let best = 0, pick = null; for (const q of cands) { const v = judge(q, g, soft, W, H, floor); if (v > best) { best = v; pick = q; } }
  if (!pick || best < 0.4) return null;
  let r = pick.map(([x, yy]) => [x / W, yy / H]); if (!fast) r = refine(r, img);
  // للداخل قليلاً حتى لا يظهر خط من المكتب على حافة الورقة
  const cx = r.reduce((a, p) => a + p[0], 0) / 4, cy = r.reduce((a, p) => a + p[1], 0) / 4, t = 0.995;
  return r.map(([x, yy]) => [Math.min(1, Math.max(0, cx + (x - cx) * t)), Math.min(1, Math.max(0, cy + (yy - cy) * t))]);
}

/* ---------------- تعديل الميل ---------------- */
function homography(from, to) {
  const A = []; from.forEach(([x, y], i) => { const [u, v] = to[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
  for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]; } }
  return A.map((r, i) => r[8] / r[i]);
}
/** quad بنسب 0..1. maxSide أقصى بُعد للناتج. turns ربع لفات مع عقارب الساعة */
export function flatten(img, quad, { maxSide = 2000, turns = 0 } = {}) {
  const q = (quad || [[0, 0], [1, 0], [1, 1], [0, 1]]).map(([x, y]) => [x * img.width, y * img.height]), len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = Math.max(len(q[0], q[1]), len(q[3], q[2])), h = Math.max(len(q[0], q[3]), len(q[1], q[2]));
  const k = Math.min(1, maxSide / Math.max(w, h)); w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
  const t = ((turns % 4) + 4) % 4, OW = t % 2 ? h : w, OH = t % 2 ? w : h, out = image(OW, OH), corners = [[0, 0], [OW, 0], [OW, OH], [0, OH]], m = homography(corners, [0, 1, 2, 3].map(i => q[(i - t + 4) % 4])), d = img.data, W = img.width, H = img.height;
  for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
    const X = x + 0.5, Y = y + 0.5, z = m[6] * X + m[7] * Y + 1, sx = Math.min(W - 1.001, Math.max(0, (m[0] * X + m[1] * Y + m[2]) / z - 0.5)), sy = Math.min(H - 1.001, Math.max(0, (m[3] * X + m[4] * Y + m[5]) / z - 0.5));
    const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, i = (y0 * W + x0) * 4, o = (y * OW + x) * 4, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, e = fx * fy;
    for (let n = 0; n < 3; n++) out.data[o + n] = d[i + n] * a + d[i + 4 + n] * b + d[i + W * 4 + n] * c + d[i + W * 4 + 4 + n] * e + 0.5;
    out.data[o + 3] = 255;
  }
  return out;
}

/* ---------------- الفلاتر ---------------- */
export const FILTERS = [['color', 'ألوان محسّنة'], ['bw', 'أبيض وأسود'], ['gray', 'رمادي'], ['photo', 'صورة'], ['original', 'الأصلية']];

/** أكبر (أو أصغر) قيمة في نافذة، بزمن لا يتأثر بحجمها (van Herk) */
function extreme(src, W, H, r, max) {
  const pick = max ? Math.max : Math.min, k = 2 * r + 1, edge = max ? -Infinity : Infinity;
  const pass = (s, n, lines, step, jump) => {
    const out = new Float32Array(s.length), M = n + 2 * r, a = new Float32Array(M), b = new Float32Array(M), v = new Float32Array(M);
    for (let l = 0; l < lines; l++) { const o = l * jump; for (let i = 0; i < M; i++) v[i] = i < r || i >= n + r ? edge : s[o + (i - r) * step]; for (let i = 0; i < M; i++) a[i] = i % k ? pick(a[i - 1], v[i]) : v[i]; for (let i = M - 1; i >= 0; i--) b[i] = i === M - 1 || (i + 1) % k === 0 ? v[i] : pick(b[i + 1], v[i]); for (let i = 0; i < n; i++) out[o + i * step] = pick(b[i], a[i + k - 1]); }
    return out;
  };
  return pass(pass(src, W, H, 1, W), H, W, W, 1);
}
/**
 * إضاءة الورقة عند كل نقطة: «إغلاق» يمحو الكتابة ويتبع حدود الظل الحادة بلا هالات.
 * داخل الصور الكبيرة الداكنة تُؤخذ الإضاءة من الورق حولها حتى لا تبهت الصورة
 */
function paperLight(img, chans) {
  const k = Math.min(1, 420 / Math.max(img.width, img.height)), W = Math.max(4, Math.round(img.width * k)), H = Math.max(4, Math.round(img.height * k)), s = resize(img, W, H).data, N = W * H;
  const grids = chans.map(ch => { const g = new Float32Array(N); for (let i = 0; i < N; i++) g[i] = ch < 0 ? lum(s, i * 4) : s[i * 4 + ch]; const r = 7; return blur(extreme(extreme(blur(g, W, H, 1), W, H, r, true), W, H, r, false), W, H, 2); });
  // لون الورق نفسه (ورق ملون أو إضاءة صفراء) لا يُعد صورة
  const tint = (() => { const a = grids.map(g => [...g].filter((_, i) => i % 7 === 0).sort((x, y) => x - y)), v = a.map(x => x[Math.floor(x.length * 0.8)] || 255), m = Math.max(...v); return v.map(x => Math.max(0.2, x / m)); })();
  // صورة داخل الورقة: ملونة، أو أغمق كثيراً مما حولها. الظل باهت اللون فلا يُحسب منها
  const col = [0, 1, 2].map(n => { const g = new Float32Array(N); for (let i = 0; i < N; i++) g[i] = s[i * 4 + n]; const r = 4; return blur(extreme(extreme(blur(g, W, H, 1), W, H, r, true), W, H, r, false), W, H, 1); }), ct = (() => { const v = col.map(g => { const a = [...g].filter((_, i) => i % 7 === 0).sort((x, y) => x - y); return a[Math.floor(a.length * 0.8)] || 255; }), m = Math.max(...v); return v.map(x => Math.max(0.2, x / m)); })();
  const top = Float32Array.from({ length: N }, (_, i) => Math.max(...col.map((g, n) => g[i] / ct[n]))), near = blur(extreme(top, W, H, 40, true), W, H, 12); let m = new Float32Array(N);
  for (let i = 0; i < N; i++) { const mn = Math.min(...col.map((g, n) => g[i] / ct[n])); m[i] = (top[i] > 30 && (top[i] - mn) / top[i] > 0.17) || top[i] < near[i] * 0.34 ? 1 : 0; }
  m = extreme(extreme(m, W, H, 7, true), W, H, 7, false);
  // الثقوب داخل الصورة منها، والبقع الصغيرة ليست صوراً
  const seen = new Uint8Array(N), blob = (from, want) => { const q = [from], all = [from]; let edge = false; seen[from] = 1; while (q.length) { const i = q.pop(), x = i % W, y = (i / W) | 0; if (!x || !y || x === W - 1 || y === H - 1) edge = true; for (const n of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (n >= 0 && n < N && !seen[n] && m[n] === want) { seen[n] = 1; q.push(n); all.push(n); } } return { all, edge }; };
  for (let i = 0; i < N; i++) if (!seen[i] && m[i] === 0) { const b = blob(i, 0); if (!b.edge && b.all.length < N * 0.2) b.all.forEach(x => { m[x] = 2; }); } for (let i = 0; i < N; i++) if (m[i] === 2) m[i] = 1;
  seen.fill(0); for (let i = 0; i < N; i++) if (!seen[i] && m[i] === 1) { const b = blob(i, 1); if (b.all.length < N * 0.004) b.all.forEach(x => { m[x] = 0; }); }
  if (m.reduce((a, v) => a + v, 0) > N * 0.75) m.fill(0);
  const wide = extreme(m, W, H, 4, true), some = wide.some(v => v);
  if (some) grids.forEach(g => { // إضاءة الورق حول الصورة تمتد داخلها
    let fill = null; for (const r of [70, 34, 16, 8]) { const a = blur(g.map((v, i) => wide[i] ? 0 : v), W, H, r), b = blur(wide.map(v => v ? 0 : 1), W, H, r); fill = fill || new Float32Array(N).fill(255); for (let i = 0; i < N; i++) if (b[i] > 0.02) { const q = Math.min(1, b[i] * 4); fill[i] = fill[i] * (1 - q) + a[i] / b[i] * q; } }
    for (let i = 0; i < N; i++) if (wide[i]) g[i] = fill[i];
  });
  const pic = some ? blur(m, W, H, 1) : null;
  const sx = (W - 1) / Math.max(1, img.width - 1), sy = (H - 1) / Math.max(1, img.height - 1);
  const read = grids.map(g => (x, y) => { const X = x * sx, Y = y * sy, x0 = X | 0, y0 = Y | 0, x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), fx = X - x0, fy = Y - y0; return Math.max(12, (g[y0 * W + x0] * (1 - fx) + g[y0 * W + x1] * fx) * (1 - fy) + (g[y1 * W + x0] * (1 - fx) + g[y1 * W + x1] * fx) * fy); });
  read.picture = pic ? (x, y) => pic[Math.round(y * sy) * W + Math.round(x * sx)] : () => 0;
  return read;
}
/** منحنى ناعم: ما تحت lo أسود، وما فوق hi أبيض */
const curve = (lo, hi, gamma) => Uint8ClampedArray.from({ length: 1024 }, (_, i) => { const t = Math.min(1, Math.max(0, (i / 1020 - lo) / (hi - lo))); return 255 * (t * t * (3 - 2 * t) * 0.6 + t * 0.4) ** gamma; });

/** إزالة حبيبات التصوير مع الحفاظ على حواف الحروف */
function denoise(d, w, h, th) {
  const src = new Uint8ClampedArray(d), off = [-4, 4, -w * 4, w * 4, -w * 4 - 4, -w * 4 + 4, w * 4 - 4, w * 4 + 4];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4, r = src[i], g = src[i + 1], b = src[i + 2]; let R = r * 2, G = g * 2, B = b * 2, n = 2;
    for (let k = 0; k < 8; k++) { const j = i + off[k], e = Math.abs(src[j] - r) + Math.abs(src[j + 1] - g) + Math.abs(src[j + 2] - b); if (e < th) { const q = 1 - e / th; R += src[j] * q; G += src[j + 1] * q; B += src[j + 2] * q; n += q; } }
    d[i] = R / n + 0.5; d[i + 1] = G / n + 0.5; d[i + 2] = B / n + 0.5;
  }
}
/** توضيح: يزيد الفرق عن المتوسط حول النقطة، ولا يلمس الحبيبات */
function sharpen(d, w, h, amount, floor) {
  const L = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = lum(d, i * 4); const m = blur(L, w, h, 1);
  for (let i = 0; i < L.length; i++) { let e = L[i] - m[i]; if (e > -floor && e < floor) continue; e = (e > 0 ? e - floor : e + floor) * amount; const o = i * 4; d[o] += e; d[o + 1] += e; d[o + 2] += e; }
}

export function applyFilter(img, mode) {
  if (mode === 'original') return img;
  const w = img.width, h = img.height, out = { data: new Uint8ClampedArray(img.data), width: w, height: h }, o = out.data;
  if (mode === 'photo') { // مدى لوني كامل بلا تبييض
    const c = new Uint32Array(256); for (let i = 0; i < o.length; i += 16) c[lum(o, i)]++; const n = o.length / 16; let lo = 0, hi = 255, a = 0; while (lo < 120 && (a += c[lo]) < n * 0.008) lo++; a = 0; while (hi > 140 && (a += c[hi]) < n * 0.008) hi--;
    denoise(o, w, h, 34); const k = 255 / Math.max(40, hi - lo); for (let i = 0; i < o.length; i += 4) { const g = lum(o, i); for (let q = 0; q < 3; q++) o[i + q] = (g + (o[i + q] - g) * 1.12 - lo) * k; } sharpen(o, w, h, 0.8, 2); return out;
  }
  const color = mode === 'color', light = paperLight(img, color ? [0, 1, 2] : [-1]), t = mode === 'bw' ? curve(0.5, 0.86, 1.2) : mode === 'gray' ? curve(0.14, 0.93, 1.25) : curve(0.1, 0.93, 1.2);
  const soft = curve(0.02, 1, 1); // الصور تحتفظ بتدرجها
  denoise(o, w, h, 42); sharpen(o, w, h, mode === 'bw' ? 1.5 : 1.3, 3);
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) { // الإضاءة تتغير ببطء: تُحسب كل 4 بكسل
    const L = light.map(f => 1020 / f(Math.min(w - 1, x + 2), Math.min(h - 1, y + 2)));
    const c = light.picture(Math.min(w - 1, x + 2), Math.min(h - 1, y + 2)) > 0.5 ? soft : t;
    for (let yy = y; yy < Math.min(h, y + 4); yy++) for (let xx = x; xx < Math.min(w, x + 4); xx++) { const i = (yy * w + xx) * 4; if (color) for (let n = 0; n < 3; n++) o[i + n] = c[Math.min(1020, o[i + n] * L[n]) | 0]; else { const v = c[Math.min(1020, lum(o, i) * L[0]) | 0]; o[i] = o[i + 1] = o[i + 2] = v; } }
  }
  return out;
}
