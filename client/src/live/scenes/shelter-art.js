// 《风与根》原画的 F45–104。只保留画面与镜头内用到的图层，每次试演独立初始化。
export function shelterArt() {
const canvas = (w, h) => {
    let q = document.createElement("canvas");
    q.width = w;
    q.height = h;
    return q;
  };
const W = 216,
  H = 384,
  PI = Math.PI,
  { cos, sin, sqrt, abs, min, max, pow } = Math,
  ink = "#201b2b",
  tau = 2 * PI;
let g,
  t,
  L,
  R,
  Y,
  Z,
  S,
  storm,
  wind,
  light,
  seed = 1;
function rnd() {
  seed = (1664525 * seed + 1013904223) >>> 0;
  return seed / 4294967296;
}
const mix = (a, b, f) => a + (b - a) * f,
  sat = (x) => max(0, min(1, x)),
  ease = (x) => x * x * (3 - 2 * x),
  u = (a, b, x = t) => ease(sat((x - a) / (b - a))),
  range = (a, b, c, d) => u(a, b) * (1 - u(c, d)),
  bump = (a, b, c) => range(a, b, b, c),
  mod = (a, b) => ((a % b) + b) % b;
function key(K, x = t) {
  let i = 0;
  while (i < K.length - 1 && K[i + 1][0] <= x) i++;
  let a = K[i],
    b = K[i + 1];
  return b ? a.slice(1).map((v, j) => mix(v, b[j + 1], u(a[0], b[0], x))) : a.slice(1);
}
function color(a, b, f) {
  return "rgb(" + [16, 8, 0].map((k) => Math.round(mix((a >> k) & 255, (b >> k) & 255, f))).join(",") + ")";
}
function save(x = 0, y = 0, rot = 0, s = 1, v = s) {
  g.save();
  g.translate(x, y);
  if (rot) g.rotate(rot);
  g.scale(s, v);
}
function end() {
  g.restore();
}
function pen(c, w) {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.stroke();
}
function paint(fill, line, w = 0.7) {
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  if (line) pen(line, w);
}
function el(x, y, w, h, c, l, k, a = 0) {
  g.beginPath();
  g.ellipse(x, y, abs(w), abs(h), a, 0, tau);
  paint(c, l, k);
}
function rect(x, y, w, h, c) {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
}
function path(p, c, l, w) {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  paint(c, l, w);
}
function curve(p, c, l, w) {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 6) g.bezierCurveTo(...p.slice(i, i + 6));
  paint(c, l, w);
}
function stops(a, c) {
  c.forEach((v, i) => a.addColorStop(i / (c.length - 1), v));
  return a;
}
function grad(x, y, X, Y, ...cs) {
  return stops(g.createLinearGradient(x, y, X, Y), cs);
}
function rad(x, y, r, ...cs) {
  return stops(g.createRadialGradient(x, y, 0, x, y, r), cs);
}
function glow(x, y, r, ...cs) {
  rect(x - r, y - r, 2 * r, 2 * r, rad(x, y, r, ...cs));
}
function cache(x, y, w, h, s, f) {
  let old = g,
    q = canvas(Math.ceil(w * s), Math.ceil(h * s));
  g = q.getContext("2d");
  g.scale(s, s);
  g.translate(-x, -y);
  g.lineJoin = g.lineCap = "round";
  f();
  g = old;
  return () => g.drawImage(q, x, y, w, h);
}
function tube(P, pal = [ink, "#704e49", "#ae8070", "#dda385", "#ffdab1"], outline = 0.6) {
  let a = [],
    b = [],
    n = P.length;
  for (let i = 0; i < n - 1; i++) {
    let A = P[max(i - 1, 0)],
      B = P[i],
      C = P[i + 1],
      D = P[min(i + 2, n - 1)];
    for (let k = 0; k < (i == n - 2 ? 13 : 12); k++) {
      let q = k / 12,
        pt = [],
        d = [];
      for (let j = 0; j < 3; j++) {
        let h = B[j],
          m = (C[j] - A[j]) / 2,
          v = 3 * (C[j] - h) - 2 * m - (D[j] - h) / 2,
          w = C[j] - h - m - v;
        pt.push(h + q * (m + q * (v + w * q)));
        d.push(m + q * (2 * v + 3 * w * q));
      }
      let r = max(0.05, pt[2] / 2) / (Math.hypot(d[0], d[1]) || 1);
      a.push([pt[0], pt[1]]);
      b.push([r * d[1], -r * d[0]]);
    }
  }
  function ribbon(p, q, c, line) {
    let f = [];
    for (let i = 0; i < a.length; i++) f.push(a[i][0] + p * b[i][0], a[i][1] + p * b[i][1]);
    for (let i = a.length - 1; i >= 0; i--) f.push(a[i][0] + q * b[i][0], a[i][1] + q * b[i][1]);
    path(f, c, line, outline * 2);
  }
  ribbon(-1, 1, pal[1], outline ? pal[0] : null);
  for (let i = 0; i < 10; i++) {
    let f = i / 10;
    ribbon(-0.57 - 0.43 * (1 - f), 1 - 1.55 * f, pal[2] + "39");
  }
  ribbon(-0.94, -0.22, pal[3] + "81");
  ribbon(-0.85, -0.53, pal[4] + "42");
}

// 土层、草皮和石块
const land = cache(-49, -6, 335, 290, 5, () => {
  seed = 35;
  let edge = [
    -40, -1, -37, 14, -40, 28, -35, 46, -38, 63, -32, 89, -35, 118, -31, 150, -36, 178, -30, 208, -34, 247,
    -30, 285,
  ];
  save();
  path([...edge, 290, 285, 290, 0], grad(0, 0, 0, 155, "#593e38", "#3c2b30", "#292129", "#221e28"), ink, 1.2);
  g.clip();
  for (let j = 0; j < 8; j++) {
    let a = [-47, 6 + j * 29];
    for (let x = -47; x < 290; x += 36)
      a.push(x + 10, j * 29 + rnd() * 12, x + 22, j * 29 + rnd() * 12, x + 36, j * 29 + rnd() * 12);
    curve([...a, 304, j * 29 + 48, 4, j * 29 + 47, -47, j * 29 + 45], "#1d182332", "#1d192238", 0.45);
  }
  function rock(x, y, w, h) {
    el(
      x,
      y,
      w,
      h,
      grad(x - w * 0.5, y + h, x + w * 0.4, y - h, "#272230", "#383345", "#504452"),
      "#221d2b",
      0.48,
      rnd() * 0.6 - 0.3,
    );
  }
  for (let [x, y, w, h] of [
    [-15, 29, 7, 5],
    [11, 46, 9, 7],
    [44, 67, 13, 10],
    [73, 42, 12, 8],
    [99, 74, 17, 11],
    [116, 32, 10, 7],
    [145, 56, 12, 9],
    [21, 105, 16, 11],
    [-15, 84, 8, 6],
    [76, 110, 13, 9],
    [129, 103, 11, 9],
    [53, 24, 5, 4],
  ])
    rock(x, y, w, h);
  for (let i = 0; i < 220; i++) {
    let x = rnd() * 325 - 36,
      y = 4 + rnd() * 225,
      r = 0.4 + rnd() ** 3 * 2.6;
    if (x > 152 || y > 122) r *= 2.9;
    rock(x, y, r, r * 0.76);
  }
  end();
  path(edge, null, "#201b2b", 1.2);
  path(
    edge.map((v, i) => (i % 2 ? v : v + 0.64)),
    null,
    "#b09baf",
    0.39,
  );
  let p = [-41, -2];
  for (let i = -39; i < 289; i += 3) p.push(i, -2 + rnd() * 0.6);
  for (let i = 287; i >= -40; i -= 3) p.push(i, rnd() * 2 + 1);
  p.push(-41, 0, -41, -2);
  path(p, grad(0, -2, 0, 2, "#89b867", "#4a8546", "#274735"), ink, 0.57);
});

// 地下根系
function leaf(x, y, l, a, C, D, w = 0.27, edge = "#183033", lw = 0.28) {
  save(x, y, a);
  let h = l * w;
  curve(
    [0, 0, l * 0.15, -h, l * 0.68, -h, l, 0, l * 0.7, h, l * 0.25, h, 0, 0],
    grad(0, -h, 0, h, C, D),
    edge,
    lw,
  );
  path([0, 0, l * 0.72, 0], null, "#263d3352", lw * 0.76);
  end();
}
function baby(h, a, shrub = false) {
  save(0, 0, 0, h / 28);
  let x = a * 16;
  tube(
    [
      [0, 0, 1.8],
      [x * 0.24, -11 + abs(a) * 3, 1.4],
      [x, -24 + abs(a) * 8, 0.9],
    ],
    ["#15262b", "#347449", "#76bd5c", "#aeee71", "#e7ffc4"],
    0.38,
  );
  for (let i = 0; i < (shrub ? 14 : 5); i++) {
    let q = i / (shrub ? 14 : 5),
      l = (shrub ? 7.4 : 8.7) * (1 - q * 0.23),
      j = i % 2 ? 1 : -1;
    leaf(
      x * (0.32 + 0.68 * q) ** 2,
      -(8 + 16 * q) * (1 - abs(a) * 0.32),
      l,
      (j < 0 ? -PI + 0.42 : -0.5) + a * 0.64 + 0.09 * sin(t * 6 + i),
      "#e0ff8f",
      "#479653",
      0.35,
      ink,
      0.39,
    );
  }
  leaf(x, -24 + abs(a) * 8, 6, -1.7 + a, "#d6ff8c", "#399147", 0.34, ink, 0.4);
  end();
}

// 镜头关键帧，依次为秒数、左树横坐标、地平线、右树横坐标、缩放
const cam = [
  [0, -128, 244, 14, 1.58],
  [0.55, 34, 247, 181, 1.63],
  [1, 40, 249, 187, 1.63],
  [1.65, 60, 244, 214, 1.71],
  [2.32, 80, 245, 239, 1.76],
  [3, 85, 245, 240, 1.72],
  [3.78, -43, 237, 111, 1.71],
];
function setup(time) {
  t = time;
  [L, Y, R, Z] = key(cam);
  let shake =
    bump(2.23, 2.35, 2.6) +
    bump(7.34, 7.48, 7.7) +
    bump(9.7, 9.85, 10) +
    bump(19.8, 20, 20.4) +
    range(21, 21.65, 25, 26) * 0.48;
  L += shake * sin(t * 91) * 1.4;
  R += shake * sin(t * 91) * 1.4;
  Y += shake * cos(t * 84) * 2.1;
  storm = 1 - u(4.52, 5.2) + range(6.83, 7.42, 9.13, 9.85) + range(19.13, 20.34, 29.04, 31.8);
  wind =
    1 -
    u(4.36, 5.03) +
    range(6.86, 7.25, 9.1, 9.8) * 0.7 +
    range(15.6, 20.88, 29.2, 31.56) +
    range(38.6, 40, 42.8, 49) * 0.31;
  light = range(4.5, 5.2, 6.85, 7.36) + range(9.2, 9.86, 19.1, 20.22) + u(37.7, 42);
  S = Z * 50;
}
const cloudbank = cache(-100, -65, 496, 162, 3, () => {
  seed = 442;
  for (let i = 0; i < 44; i++) {
    let x = rnd() * 460 - 90,
      y = 23 * rnd(),
      r = rnd() * 23 + 24;
    glow(x, y, r, "#111423", "#1c1e2ffc", "#17192500");
  }
  for (let i = 0; i < 30; i++) {
    let x = rnd() * 460 - 90,
      y = 30 * rnd() - 17,
      r = rnd() * 27 + 18;
    glow(x, y, r, "#424c74", "#353c60dc", "#25293b00");
  }
});
function sky() {
  let pal = [
    [0x181e38, 0x373f69, 0x8c91be, 0x242944],
    [0x4975ac, 0xbfcae6, 0xffdead, 0xa29cca],
    [0x283142, 0x4b586a, 0x8a9ba2, 0x353746],
    [0x56377e, 0xd18bb3, 0xffe8b9, 0x633571],
    [0x111625, 0x20293d, 0x4e5972, 0x111634],
    [0x192645, 0x505c98, 0xefaeb6, 0x3f3862],
    [0x527db7, 0xc0c7e6, 0xffe2bf, 0x9b8cb6],
  ];
  let j = t < 6.7 ? 0 : t < 9 ? 1 : t < 19 ? 2 : t < 29 ? 3 : t < 37 ? 4 : 5;
  let f = [u(4.44, 5.3), u(6.79, 7.41), u(9.13, 9.81), u(19.23, 20.6), u(29.3, 31.26), u(37.94, 41.5)][j];
  let [a, b, c, d] = pal[j].map((v, i) => color(v, pal[j + 1][i], f));
  let y = Y - 1,
    suny = y - 37 * light - 6,
    sunx = 53 + 7 * sin(t * 0.42);
  rect(0, 0, 216, 384, grad(0, 0, 0, y + 5, a, b, c));
  rect(0, y, 216, 210 + abs(230 - y), grad(0, y, 0, y + 120, c, d));
  seed = 8;
  for (let i = 0; i < 76; i++) el(rnd() * 216, rnd() * y * 0.81, rnd() * 0.39, 0.3, "#ffffff27");
  for (let i = 0; i < 12; i++) {
    let x = mod(rnd() * 380 - 7 * t - 17 * wind, 380) - 82;
    el(x, 27 + rnd() * (y - 35), 30 + rnd() * 67, rnd() * 4 + 0.6, "#fdf5ff19");
  }
  save();
  g.globalAlpha = 1 - storm;
  glow(sunx, suny, 116, "#fffdeb", "#fffde17d", "#ffefc800");
  el(sunx, suny, 11 + light * 16, 11 + light * 16, "#fffde542");
  end();
  for (let m = 0; m < 2; m++) {
    let p = [-10, y + 14];
    for (let x = -10; x < 238; x += 12) p.push(x, y - 3 + 3 * sin(x * 0.08 + t * 0.08) - rnd() * 5 + m * 6);
    path([...p, 234, y + 14], grad(0, y - 13, 0, y + 14, m ? "#313246bf" : "#52557890", d + "", c));
  }
  for (let i = 0; i < 18; i++) {
    save(rnd() * 216, y + 10 + rnd() * 108, 0, 1, 0.52);
    glow(0, 0, rnd() * 49 + 21, "#eeeaff34", "#dedfff00");
    end();
  }
  save(-41 - 39 * sin(t * 0.72), -70 + storm * 105);
  g.globalAlpha = storm;
  cloudbank();
  end();
  for (let k of [4.71, 6.98, 9.38])
    if (abs(t - k) < 0.37) {
      let x = 106 - 930 * (t - k);
      glow(x, 134, 99, "#fff", "#ffe994af", "#ffffcc00");
      rect(0, 0, W, H, grad(x - 40, 0, x + 40, 0, "#ffffff00", "#ffecc87f", "#ffffff00"));
    }
}
function weather() {
  seed = 124;
  let rain = range(6.94, 7.33, 9, 9.7) * 0.5 + range(19.5, 20.4, 29.23, 30.57);
  for (let i = 0; i < 142 * rain; i++) {
    let x = mod(rnd() * 250 - t * 240, 250) - 16,
      y = mod(rnd() * 448 + t * 365, 448) - 32,
      r = 3 + rnd() * 13;
    path([x, y, x - r * 0.64, y + r], null, "#cbdfff34", 0.27);
  }
  if (wind > 0.01) {
    save();
    g.globalAlpha = wind * 0.72;
    for (let i = 0; i < 32; i++) {
      let x = mod(rnd() * 335 - t * (95 + rnd() * 88), 335) - 85,
        y = rnd() * (Y + 23),
        r = rnd() * 4 + 1;
      curve([x, y, x + 8, y - 1, x + 32, y + 2, x + 75, y], null, "#eaf3ff46", 0.48);
      if (i % 3 == 1)
        curve(
          [
            x,
            y,
            x - r * 2,
            y,
            x - r * 2,
            y - r * 2,
            x,
            y - r * 2,
            x + r,
            y - r * 2,
            x + r,
            y - r,
            x + 0.6 * r,
            y - r,
          ],
          null,
          "#eaf3ff5a",
          0.47,
        );
    }
    end();
  }
  seed = 452;
  let count = range(15.6, 19.5, 29, 31) * 54 + range(38, 42, 49.5, 54) * 14 + range(7.5, 8.3, 9, 9.9) * 11;
  for (let i = 0; i < count; i++) {
    let x = mod(rnd() * 300 - (t - 40) * ((i % 3) * 38 + 93) * (t > 32 ? 0.34 : 1), 300) - 40,
      y = mod(rnd() * 241 + 20 * t, 255) + 17 * sin(t * 4 + i * 4);
    leaf(x, y, 2 + rnd() * 4, t * 7 + i, "#a4d370", "#548357", 0.28, "#13282b", 0.23);
  }
  for (let k of [20.91, 21.39, 26.64, 27.87])
    if (abs(t - k) < 0.14) {
      let x = k < 22 ? 39 : 186;
      save();
      g.globalAlpha = 1 - abs(t - k) / 0.14;
      path([x, 46, x - 14, 98, x - 2, 93, x - 20, 143, x - 13, 167, x - 22, 196], null, "#dce6ff", 0.85);
      rect(0, 0, W, H, "#eff7ff53");
      end();
    }
}

// 玻璃罩及金属边框
function glass(x, y, w, h, a = 0, bands = 0) {
  save(x, y, a);
  let r = w / 2,
    b = -h + r + 4,
    k = 0.552 * r,
    c = "#282337";
  function rim(j) {
    el(0, j, r, (3.6 * w) / 43, null, c, (1.92 * w) / 43);
    el(
      0,
      j,
      r,
      (3.6 * w) / 43,
      null,
      grad(-r, 0, r, 0, "#996730", "#ffe99a", "#a1743c", "#fadc96"),
      (1.14 * w) / 43,
    );
  }
  g.beginPath();
  g.moveTo(-r, 0);
  g.lineTo(-r, b);
  g.bezierCurveTo(-r, b - k, -k, b - r, 0, b - r);
  g.bezierCurveTo(k, b - r, r, b - k, r, b);
  g.lineTo(r, 0);
  paint(
    grad(-r, 0, r, 0, "#badfff4f", "#eaf5ff2c", "#9bcced0e", "#7e96bb14", "#e6f5ff37"),
    "#28344b9a",
    1.16,
  );
  pen("#f1f8ffbb", 0.63);
  curve(
    [
      -r * 0.8,
      -3,
      -r * 0.81,
      b,
      -r * 0.86,
      b - r * 0.4,
      -r * 0.46,
      b - r * 0.86,
      -r * 0.88,
      b - r * 0.28,
      -r * 0.48,
      b,
      -r * 0.8,
      -3,
    ],
    grad(0, b - r, 0, 0, "#fff9", "#ffffff11"),
  );
  for (let i = 0; i <= bands; i++) rim((i * b) / (bands + 1));
  let s = w * 0.08;
  el(0, -h + 1, s, s, rad(-s * 0.45, -h + 1 - s * 0.42, 1.7 * s, "#fff2c4", "#bb8d47", "#4d332a"), ink, 0.68);
  end();
}
function dust(x, y, start, r = 1) {
  let f = sat((t - start) / 0.55);
  if (f <= 0 || f >= 1) return;
  seed = 9;
  save(x, y, 0, r);
  g.globalAlpha = (1 - f) ** 2;
  el(0, 0, 15 + f * 64, 3 + f * 9, null, "#fff", 1.8);
  for (let i = 0; i < 28; i++) {
    let q = rnd() * 2 - 1,
      X = q * (20 + f * 73),
      v = -(rnd() * 23 + 3) * sin(f * 2.8);
    glow(X, v, rnd() * 12 + 3, "#fffbeaab", "#ffeac700");
    if (i % 4 == 1) el(X, v, 1.6, 0.96, "#63493a", ink, 0.32, t * 12);
  }
  end();
}
const white = ["#fffffd", "#f0f4ff", "#bcc4e7", "#8893c3"];

// 人物姿势数组依次是头、髋、双脚、双手的二维坐标
function man(x, y, h, P, face = -1) {
  save(x, y, 0, h / 50);
  let [a, b, c, d, e, f, i, j, k, l, m, n] = P,
    hip = [c, d],
    head = [a, b],
    len = Math.hypot(c - a, d - b) || 1,
    neck = [a + ((c - a) * 6.35) / len, b + ((d - b) * 6.35) / len];
  function joint(A, B, m, s) {
    let dx = B[0] - A[0],
      dy = B[1] - A[1],
      r = max(0.01, Math.hypot(dx, dy)),
      v = s * min(m * 0.91, sqrt(max(0.32, m * m - r * r * 0.25)));
    return [(A[0] + B[0]) * 0.5 - (dy * v) / r, (A[1] + B[1]) * 0.5 + (dx * v) / r];
  }
  function limb(A, B, w, outline, dim = false) {
    let [x, y] = A,
      [X, Y] = B,
      dx = X - x,
      dy = Y - y,
      r = Math.hypot(dx, dy) || 1;
    let p = (-dy * w * 0.57) / r,
      q = (dx * w * 0.57) / r;
    if (p + q < 0) {
      p *= -1;
      q *= -1;
    }
    path(
      [x, y, X, Y],
      null,
      outline
        ? "#151425"
        : grad(x - p, y - q, x + p, y + q, ...(dim ? ["#e7e8fb", "#bcc5e5", "#818ab4"] : white)),
      w + (outline ? 1.47 : 0),
    );
  }
  function chain(points, widths, dim = false) {
    for (let outline of [true, false])
      for (let j = 0; j < widths.length; j++) limb(points[j], points[j + 1], widths[j], outline, dim);
  }
  let A = [e, f - 1.6],
    B = [i, j - 1.6],
    C = [k, l],
    D = [m, n];
  function leg(T, dim) {
    let knee = joint(hip, T, 11.17, -face);
    if (t > 35.45 || (t > 2.1 && t < 2.95) || (t > 25 && t < 31)) {
      let m = u(-18, -8, d);
      knee[0] = mix(knee[0], c + (T[0] > c ? -1 : 1) * 3, m);
      knee[1] = mix(knee[1], -1.8, m);
    }
    if (b > -25 && d > -10 && abs(T[0] - c) > 9) knee[1] = min(-2, knee[1]);
    knee[1] = min(-1.5, knee[1]);
    chain([hip, knee, T, [T[0] + 4.1 * face, T[1]]], [3.36, 3.04, 3.23], dim);
  }
  function arm(T, dim) {
    let s = T[1] < neck[1] ? (T[0] > neck[0] ? -1 : 1) : face;
    if (t > 21.4 && t < 25.6) s = -1;
    if (t < 2.2 || (t > 39.58 && t < 40.47) || (t > 42.76 && t < 43.22)) s = T[0] > neck[0] ? 1 : -1;
    if (t > 20.73 && t < 21.43) s = 1;
    if (t > 40.45 && t < 42.68) s = -1;
    let elbow = joint(neck, T, 9.32, s);
    elbow[1] = min(-1.8, elbow[1]);
    chain([neck, elbow, T], [2.95, 2.73], dim);
    el(...T, 1.61, 1.62, dim ? "#c3cbed" : "#e4ebff", "#242039", 0.44);
  }
  arm(C, true);
  leg(A, true);
  let spine = [mix(c, neck[0], 0.51) - face * 1.5, mix(d, neck[1], 0.5)];
  chain([hip, spine, neck], [4.04, 4.25]);
  leg(B, false);
  el(a, b, 5.15, 5.21, rad(a - 2, b - 2.8, 8.3, ...white), ink, 0.76);
  arm(D, false);
  if (t < 2.2 || (t > 20.65 && t < 24.98) || (t > 39.5 && t < 43.4) || (t > 42.7 && t < 43.35))
    el(a, b, 5.15, 5.21, rad(a - 2, b - 2.8, 8.3, ...white), ink, 0.76);
  end();
}
function poseK(K) {
  return key(K.map(([t, p]) => [t, ...p]));
}
function run(x, h, dir, carry = false) {
  let r = t * 19,
    a = sin(r),
    v = cos(r),
    P = [
      dir * 5,
      -42,
      0,
      -21,
      16 * a,
      -9 * max(0, v),
      -16 * a,
      -9 * max(0, -v),
      dir * 6 - 14 * a,
      -27 + 7 * v,
      dir * 6 + 14 * a,
      -27 - 7 * v,
    ];
  let y = Y - abs(a) * 3;
  if (carry) {
    P.splice(8, 4, -11, -49, 6, -49);
    glass(x - (2.5 * h) / 50, y - (49 * h) / 50, h * 0.5, h * 0.72, -0.08);
  }
  man(x, y, h, P, dir);
}

// 开场护苗
function opening(impact) {
  if (t < 0.59) {
    run(
      key([
        [0, 184],
        [0.59, 124],
      ])[0],
      76,
      -1,
      true,
    );
    return;
  }
  if (t < 3.04) {
    let [x, hy, hx, gy, ang, hei] = key([
      [0.59, 124, -42, 120, -49, -0.08, 76],
      [1, 107, -42, 84, -53, -0.73, 83],
      [1.55, 100, -41, 100, -48, 0.12, 83],
      [1.91, 104, -46, 100, -53, 0.02, 83],
      [2.05, 103, -51, 95, -58, -0.2, 83],
      [2.21, 108, -36, 82, -30, -0.19, 83],
      [2.34, 103, -27, 80, 0, 0, 84],
      [2.6, 102, -29, 82, 0, 0, 84],
      [2.86, 119, -34, 85, 0, 0, 84],
      [3.04, 147, -43, 85, 0, 0, 83],
    ]);
    let f = hei / 50,
      j = u(2.04, 2.34),
      q = u(2.69, 3.04),
      r = hei * (0.25 + 0.055 * u(0.6, 1.7));
    if (t >= 2.34) hx = L;
    glass(hx, Y + gy * f, r * 2, hei * (0.71 + 0.12 * u(0.6, 1.7)), ang);
    let P = poseK([
      [0.59, [-4, -42, 0, -21, 11, -3, -11, 0, 0, 0, 0, 0]],
      [1, [0, -42, -4, -22, -8, 0, -14, 0, 0, 0, 0, 0]],
      [1.55, [0, -41, 2, -21, 6, 0, -4, 0, 0, 0, 0, 0]],
      [2.05, [0, -51, 3, -30, 7, -5, 13, -6, 0, 0, 0, 0]],
      [2.34, [-4, -27, 19, -14, 36, 0, 30, -1, 0, 0, 0, 0]],
      [2.72, [-4, -29, 18, -14, 36, 0, 29, -1, 0, 0, 0, 0]],
      [3.04, [-2, -42, 1, -21, 13, 0, 1, 0, -11, -30, -8, -21]],
    ]);
    for (let i = 0; i < 2; i++) {
      let w = (i ? 1 : -1) * r * 0.71 + u(2.2, 2.4) * (i ? -1 : 23);
      P[8 + i * 2] = mix((hx - x + cos(ang) * w) / f, P[8 + i * 2], q);
      P[9 + i * 2] = mix(gy + (sin(ang) * w) / f - 4 * u(2.2, 2.4), P[9 + i * 2], q);
    }
    man(x, Y, hei, P);
    dust(L, Y, 2.31, impact);
    return;
  }
  if (t < 3.7) {
    run(
      key([
        [3.04, 147],
        [3.31, 136],
        [3.7, 80],
      ])[0],
      78,
      1,
    );
    return;
  }
}

function treeScene() {
  const z = (R - L) / 90;
  save(L, Y, 0, z, Z);
  land();
  end();
  save(R, Y, 0, Z);
  baby(18 + 2 * wind, -1.13 + 0.08 * sin(14 * t));
  end();
  save(L, Y, 0, Z);
  baby(18 + 13 * u(2.36, 2.81), (-1.12 + 0.11 * sin(t * 14)) * (1 - u(2.29, 2.78)));
  end();
  if (t >= 3.04) glass(L, Y, 30 * Z, 41 * Z);
}

function title(txt, x, y, size, alpha = 1, align = "center") {
  if (alpha <= 0.001) return;
  save(x, y);
  g.globalAlpha = alpha;
  g.font = "bold " + size + 'px "DejaVu Sans",Arial,sans-serif';
  g.textAlign = align;
  g.textBaseline = "middle";
  g.shadowBlur = size * 1.15;
  g.shadowColor = "#16142fa8";
  g.shadowOffsetY = 2;
  g.strokeStyle = "#101221";
  g.lineWidth = size * 0.18;
  g.strokeText(txt, 0, 0);
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  g.fillStyle = "#f5f5fa";
  g.fillText(txt, 0, 0);
  end();
}

return function draw(ctx, time, impact) {
  g = ctx;
  setup(time);
  g.lineCap = g.lineJoin = "round";
  sky();
  treeScene();
  opening(impact);
  weather();
  rect(0, 0, W, H, rad(108, 190, 251, "#1a264000", "#34428008", "#11132d31"));
  if (storm > 0.01) rect(0, 0, W, H, "rgba(19,37,83," + storm * 0.19 + ")");
  title("SHELTERED", L, Y - 88, 7.2, range(2.63, 2.81, 6.66, 6.94));
};
}
