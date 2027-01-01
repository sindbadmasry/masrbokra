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
/**
 * أركان الورقة بنسب 0..1، أو null إن لم تظهر ورقة واضحة.
 * ثلاث طرق والأفضل يُختار: الورقة أفتح، أو أقل لوناً من المكتب (مع الظل)، أو مساحة ناعمة محاطة بحافة (مكتب أبيض)
 */
export function detectPaper(img) {
  const k = 260 / Math.max(img.width, img.height), W = Math.max(8, Math.round(img.width * k)), H = Math.max(8, Math.round(img.height * k)), d = resize(img, W, H).data, N = W * H;
  const g = new Uint8Array(N), c = new Uint8Array(N), e = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const o = i * 4, mx = Math.max(d[o], d[o + 1], d[o + 2]), s = mx ? (mx - Math.min(d[o], d[o + 1], d[o + 2])) / mx : 0; g[i] = lum(d, o); c[i] = mx < 30 ? 0 : 255 * (1 - s); }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; let m = 0; for (let n = 0; n < 3; n++) { const a = (q) => d[q * 4 + n], gx = a(i + 1) - a(i - 1) + (a(i - W + 1) - a(i - W - 1) + a(i + W + 1) - a(i + W - 1)) / 2, gy = a(i + W) - a(i - W) + (a(i + W - 1) - a(i - W - 1) + a(i + W + 1) - a(i - W + 1)) / 2; m = Math.max(m, Math.abs(gx) + Math.abs(gy)); } e[i] = Math.min(255, m / 2); }
  const a = otsu(g), b = otsu(c), masks = [...[0, 18, -14, 34].map(t => i => g[i] > a + t), ...[0, 14, -14].map(t => i => c[i] > b + t), i => c[i] > b && g[i] > a * 0.55, ...[7, 12, 20].map(t => i => e[i] <= t)];
  let pick = null;
  masks.forEach((on, kind) => {
    const lab = new Uint8Array(N), stack = [], smooth = kind > 7;
    for (let i = 0; i < N; i++) {
      if (lab[i] || !on(i)) continue;
      lab[i] = 1; stack.push(i); const min = new Int32Array(H).fill(W), max = new Int32Array(H).fill(-1); let size = 0;
      while (stack.length) { const q = stack.pop(), x = q % W, y = (q / W) | 0; size++; if (x < min[y]) min[y] = x; if (x > max[y]) max[y] = x; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy, j = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && !lab[j] && on(j)) { lab[j] = 1; stack.push(j); } } }
      if (size < N * 0.1) continue;
      const grow = smooth ? 1.5 : 0, pts = []; for (let y = 0; y < H; y++) if (max[y] >= 0) pts.push([min[y] - grow, y - grow], [max[y] + 1 + grow, y - grow], [min[y] - grow, y + 1 + grow], [max[y] + 1 + grow, y + 1 + grow]);
      const h = hull(pts), q = toQuad(h); if (!q) continue;
      const aq = area(q), cover = aq / N, fill = size / aq, shape = aq / area(h), edge = q.filter(([x, y]) => x < W * 0.012 || y < H * 0.012 || x > W * 0.988 || y > H * 0.988).length;
      if (cover < 0.13 || cover > 0.975 || fill < (smooth ? 0.55 : 0.72) || shape < 0.9) continue;
      const score = Math.sqrt(cover) * Math.min(1, fill + (smooth ? 0.15 : 0)) * shape ** 3 * 0.6 ** edge; if (!pick || score > pick.score) pick = { score, q };
    }
  });
  // للداخل قليلاً حتى لا يظهر خط من المكتب على حافة الورقة
  const cx = pick && pick.q.reduce((s, q) => s + q[0], 0) / 4, cy = pick && pick.q.reduce((s, q) => s + q[1], 0) / 4, tuck = (v, c) => c + (v - c) * 0.992;
  return pick && pick.score > 0.2 ? orderCorners(pick.q).map(([x, y]) => [Math.min(1, Math.max(0, tuck(x, cx) / W)), Math.min(1, Math.max(0, tuck(y, cy) / H))]) : null;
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

/** إضاءة الورقة في كل منطقة: أفتح لون في المربع، منعَّمة، ولا تقل عن حد حتى لا تُمحى الصور الداكنة */
function paperLight(img, channels) {
  const B = Math.max(12, Math.round(Math.max(img.width, img.height) / 48)), gw = Math.ceil(img.width / B), gh = Math.ceil(img.height / B), d = img.data;
  return channels.map(ch => {
    const grid = new Float32Array(gw * gh), h = new Uint32Array(256);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      h.fill(0); let n = 0;
      for (let y = gy * B; y < Math.min(img.height, (gy + 1) * B); y += 2) for (let x = gx * B; x < Math.min(img.width, (gx + 1) * B); x += 2) { const i = (y * img.width + x) * 4; h[ch < 0 ? lum(d, i) : d[i + ch]]++; n++; }
      let acc = 0, v = 255; while (v > 0 && (acc += h[v]) < n * 0.18) v--; grid[gy * gw + gx] = v;
    }
    const sorted = [...grid].sort((a, b) => a - b), floor = sorted[Math.floor(sorted.length * 0.8)] * 0.52;
    let g = grid.map(v => Math.max(floor, v));
    for (let pass = 0; pass < 3; pass++) { const n = new Float32Array(g.length); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let s = 0, c = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < gw && Y < gh) { s += g[Y * gw + X]; c++; } } n[y * gw + x] = Math.max(s / c, pass ? 0 : g[y * gw + x]); } g = n; }
    return (x, y) => { const X = Math.min(gw - 1, Math.max(0, x / B - 0.5)), Y = Math.min(gh - 1, Math.max(0, y / B - 0.5)), x0 = X | 0, y0 = Y | 0, x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1), fx = X - x0, fy = Y - y0; return (g[y0 * gw + x0] * (1 - fx) + g[y0 * gw + x1] * fx) * (1 - fy) + (g[y1 * gw + x0] * (1 - fx) + g[y1 * gw + x1] * fx) * fy; };
  });
}
/** منحنى: ما تحت lo أسود، وما فوق hi أبيض */
const curve = (lo, hi, gamma) => Uint8ClampedArray.from({ length: 256 }, (_, i) => { const t = Math.min(1, Math.max(0, (i / 255 - lo) / (hi - lo))); return 255 * t ** gamma; });

function sharpen(img, amount) {
  const { data: d, width: w, height: h } = img, src = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = (y * w + x) * 4; for (let n = 0; n < 3; n++) { const c = src[i + n], m = (src[i - 4 + n] + src[i + 4 + n] + src[i - w * 4 + n] + src[i + w * 4 + n]) / 4; d[i + n] = c + (c - m) * amount; } }
  return img;
}

export function applyFilter(img, mode) {
  if (mode === 'original') return img;
  const out = image(img.width, img.height), d = img.data, o = out.data, w = img.width, h = img.height;
  if (mode === 'photo') { // مدى لوني كامل بلا تبييض
    const c = new Uint32Array(256); for (let i = 0; i < d.length; i += 16) c[lum(d, i)]++; const n = d.length / 16; let lo = 0, hi = 255, a = 0; while (lo < 120 && (a += c[lo]) < n * 0.008) lo++; a = 0; while (hi > 140 && (a += c[hi]) < n * 0.008) hi--;
    const t = curve(lo / 255, hi / 255, 0.95); for (let i = 0; i < d.length; i += 4) { const g = lum(d, i); for (let k = 0; k < 3; k++) o[i + k] = t[Math.min(255, Math.max(0, g + (d[i + k] - g) * 1.12)) | 0]; o[i + 3] = 255; } return sharpen(out, 0.5);
  }
  const color = mode === 'color', light = paperLight(img, color ? [0, 1, 2] : [-1]), t = mode === 'bw' ? curve(0.5, 0.8, 1.25) : mode === 'gray' ? curve(0.12, 0.9, 1.15) : curve(0.1, 0.9, 1.12);
  // الإضاءة تتغير ببطء: تُحسب كل 4 بكسل
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    const L = light.map(f => f(x, y));
    for (let yy = y; yy < Math.min(h, y + 4); yy++) for (let xx = x; xx < Math.min(w, x + 4); xx++) { const i = (yy * w + xx) * 4; if (color) for (let n = 0; n < 3; n++) o[i + n] = t[Math.min(255, d[i + n] / L[n] * 255) | 0]; else { const v = t[Math.min(255, lum(d, i) / L[0] * 255) | 0]; o[i] = o[i + 1] = o[i + 2] = v; } o[i + 3] = 255; }
  }
  return sharpen(out, mode === 'bw' ? 0.35 : 0.7);
}
