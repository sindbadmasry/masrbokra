// صورة مولدة لورقة على مكتب، لاختبارات السكانر
/** ورقة مائلة على مكتب غامق، بإضاءة متدرجة وسطور سوداء وختم أزرق */
export function photo(W = 640, H = 860, q = [[90, 70], [560, 110], [520, 800], [60, 760]], desk = [92, 66, 48], shadow = 0) {
  const d = new Uint8ClampedArray(W * H * 4), inside = (x, y) => q.every((p, i) => { const n = q[(i + 1) % 4]; return (n[0] - p[0]) * (y - p[1]) - (n[1] - p[1]) * (x - p[0]) >= 0; });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, shade = (0.62 + 0.38 * x / W) * (1 - shadow * Math.exp(-((x - 120) ** 2 + (y - 650) ** 2) / 50000)), on = inside(x, y); let c = on ? [235, 228, 210] : desk; if (on && y % 40 < 5 && x > 150 && x < 460) c = [40, 40, 45]; if (on && Math.hypot(x - 400, y - 640) < 34) c = [40, 60, 190]; for (let n = 0; n < 3; n++) d[i + n] = c[n] * shade; d[i + 3] = 255; }
  return { img: { data: d, width: W, height: H }, quad: q.map(([x, y]) => [x / W, y / H]) };
}
