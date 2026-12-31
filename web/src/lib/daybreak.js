// The sky and ridges are fixed for a viewport. Only the sunlight, birds and
// water need to be drawn again as the sun rises.
const { sin, cos, abs, floor, round, min, PI } = Math;

function randomSequence() {
  let seed = 8248;
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function smooth(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
}

function makeNoise(random) {
  const grid = Float32Array.from({ length: 65536 }, () => random() * 2 - 1);
  return (x, y = 0) => {
    const i = floor(x), j = floor(y), k = (i + 163 * j) & 65535;
    const dx = smooth(x - i), dy = smooth(y - j);
    const top = grid[k] + (grid[(k + 1) & 65535] - grid[k]) * dx;
    const bottom = grid[(k + 163) & 65535] + (grid[(k + 164) & 65535] - grid[(k + 163) & 65535]) * dx;
    return top + (bottom - top) * dy;
  };
}

function layer(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = round(width);
  canvas.height = round(height);
  return canvas.getContext("2d", { willReadFrequently: true });
}

function gradient(ctx, top, bottom, colors) {
  const fill = ctx.createLinearGradient(0, top, 0, bottom);
  for (const [offset, color] of colors) fill.addColorStop(offset, color);
  return fill;
}

function haze(ctx, x, y, width, height, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(width, height);
  const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  fill.addColorStop(0, color);
  fill.addColorStop(1, color.slice(0, 7) + "00");
  ctx.fillStyle = fill;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function circle(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * PI);
  ctx.fill();
}

function drawSky(ctx, w, horizon, portrait) {
  const random = randomSequence();
  ctx.fillStyle = gradient(ctx, 0, horizon, [
    [0, "#010504"], [.36, "#020908"], [.57, "#061915"],
    [.75, "#10443a"], [.9, "#47ae87"], [1, "#caf8a8"],
  ]);
  ctx.fillRect(0, 0, w, horizon);
  haze(ctx, w / 2, horizon, w * .85, horizon * .52, "#60fac13a");
  haze(ctx, w / 2, horizon, w * .48, horizon * .28, "#a8ffacb0");
  for (let i = 0; i < 2100; i++) {
    const x = random(), y = random() * .88;
    const radius = random() ** 7 * (portrait ? .75 : 1.43) + .25;
    ctx.globalAlpha = random() ** 2 * (.2 + .8 * smooth((abs(x - .5) - .02) / .38)) * smooth((.88 - y) / .29);
    circle(ctx, w * x, horizon * y, radius, "#dbffe4");
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 32; i++) {
    haze(ctx, w * random(), horizon * (1 - .35 * random()), w * random() * .48, 2 + 7 * random(), "#a8f5b723");
  }
}

function starlight(ctx, w, horizon, portrait, time) {
  for (let i = 1; i <= 16; i++) {
    const x = ((i * 17) % 28) / 28;
    if (abs(x - .5) < .2) continue;
    const size = (portrait ? .22 : .39) + .18 * sin(31 * i);
    ctx.save();
    ctx.translate(x * w, (.09 + ((37 * i) % 63) * .01) * horizon);
    ctx.scale(size, size);
    ctx.globalAlpha = .23 + .53 * (.5 + .5 * sin(i * 17 + time * 2));
    haze(ctx, 0, 0, 18, 18, "#a7ffba68");
    haze(ctx, 0, 0, 10, 2, "#f5ffdb");
    haze(ctx, 0, 0, 2, 12, "#f5ffdb");
    circle(ctx, 0, 0, 2.2, "#f5ffdb");
    ctx.restore();
  }
}

// Distance from the centre, roughness, height, and the two ends of each
// ridge's atmospheric gradient, in order from the far shore to the viewer.
const ridges = [
  [0, .1, .26, "#529e86", "#bbf7b6"],
  [.06, .09, .31, "#256957", "#91d898"],
  [.105, .14, .24, "#134a3f", "#62b88b"],
  [.134, .12, .315, "#072b29", "#359676"],
  [.17, .074, .19, "#041916", "#216856"],
  [.234, .105, .28, "#010807", "#0a3d32"],
  [.297, .164, .39, "#010404", "#0c2624"],
];

function drawShore(ctx, w, horizon, portrait, noise) {
  const random = randomSequence();
  const peaks = x => noise(x) + .47 * noise(x * 2.18) + .24 * noise(x * 4.19) +
    .106 * noise(x * 9) + .064 * noise(x * 19) + .039 * noise(x * 39) + .016 * noise(x * 80);
  for (const [level, [start, roughness, height, near, far]] of ridges.entries()) {
    for (const side of [-1, 1]) {
      const edge = start + .07 * random();
      const offset = level * 247.1 + side * 3.67;
      const slope = .945 + .235 * sin(offset);
      const fill = ctx.createLinearGradient(w / 2, 0, w / 2 + side * w / 2, 0);
      fill.addColorStop(.29, far);
      fill.addColorStop(1, near);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(w / 2, horizon + 1);
      for (let i = 0; i <= w; i++) {
        const u = i / (2 * w), x = w / 2 + side * i / 2;
        const d = (u - edge) * 2;
        const crags = peaks(3.72 * d + offset) + .12 * peaks(22 * d + offset * 2);
        const rise = height * (d + .05) * slope + roughness * (crags + .13) * smooth(d / .38) * .62;
        let y = horizon + 1 + level * 4 - horizon * (portrait ? .79 : 1) * rise;
        if (d < 0) y -= d * 330;
        y = Math.max(y, horizon + 5 - smooth((u - .005) / .19) * 285);
        if (level >= 4 && u > .28 && random() < .22) {
          const fir = (1 + random() * 6) * (level - 3) * smooth((u - .28) / .22);
          ctx.lineTo(x, y - fir);
        }
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w / 2 + side * w / 2, horizon + 1);
      ctx.fill();
    }
  }
  haze(ctx, w / 2, horizon, w * .62, 27, "#d1ffb82e");
}

function drawBirds(ctx, x, horizon, radius, portrait, time) {
  for (let i = 0; i < 9; i++) {
    const drift = (portrait ? .22 : .44) + i * (portrait ? .123 : .166) + .087 * sin(12 * i);
    const altitude = .62 + .21 * sin(i * .82) + .06 * cos(i * 12) + .072 * i;
    const scale = (portrait ? .62 : 1) * (.6 + .54 * abs(cos(i * 1.5)));
    const wing = 2.6 + 2.5 * sin(time * 5 + i * 5);
    ctx.save();
    ctx.translate(x + radius * (drift + (time - 2.4) * .117), horizon - radius * altitude + sin(time * 1.34 + i) * 5);
    ctx.scale(scale, scale);
    ctx.rotate(-.34 + .22 * sin(i * 44));
    ctx.strokeStyle = "#0b281f";
    ctx.lineWidth = 1.38;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-6, -wing);
    ctx.quadraticCurveTo(-2, -3, 0, 0);
    ctx.quadraticCurveTo(1, -3, 6, 1.3 - wing);
    ctx.stroke();
    ctx.restore();
  }
}

// Sample the actual sky and silhouettes above the waterline. Perspective
// makes distant waves shorter. Bound the pixel work independently of DPR.
function makeReflection(ctx, w, h, horizon, radius, portrait, noise) {
  const scale = min(1, 960 / w);
  const width = round(w * scale), rows = round((h - horizon) * scale);
  const depth = round(min(horizon, 398) * scale);
  const lake = layer(width, rows), sample = layer(width, depth);
  const image = lake.createImageData(width, rows);
  const pixels = image.data;
  const shade = gradient(ctx, horizon, h, [[0, "#00261714"], [.41, "#02080926"], [1, "#000706bb"]]);
  const waterline = ctx.canvas.height * horizon / h;
  const above = ctx.canvas.height * depth / (h * scale);
  return time => {
    sample.drawImage(ctx.canvas, 0, waterline - above, ctx.canvas.width, above, 0, 0, width, depth);
    const sky = sample.getImageData(0, 0, width, depth).data;
    let n = 0;
    const speed = time * .77;
    for (let j = 0; j < rows; j++) {
      const d = (j + 1) / rows;
      const waveWidth = (.08 + d * .92) * (portrait ? 19 : 27) * scale;
      const distance = 42 / (d + .26);
      for (let i = 0; i < width; i++) {
        const x = (i - width / 2) / waveWidth;
        const a = noise(x + .1 * speed, distance + speed);
        const b = noise(x * .32, distance * .41 - speed * .64);
        const c = noise(x * 2.51 - (distance + speed) * .22, distance * 1.88 + speed * 1.21);
        const wave = a * .49 + c * .25 + .45 * b;
        const drift = (b * 32 + wave * 117 + c * 26) * d;
        const sx = min(width - 1, Math.max(0, i + round((portrait ? .65 : 1) * drift * scale)));
        const sy = depth - 1 - min(depth - 1, floor(abs(j * .91 + (wave * (3 + 310 * d) + 18 * d) * scale)));
        const k = 4 * (sy * width + sx);
        const sun = Math.max(0, 1 - abs(sx - width / 2) / (radius * 1.2 * scale));
        const spark = sun * Math.max(0, wave - .1) * 225 * (1 - d * .73);
        const light = (.86 - .58 * d) * (1 - .18 * wave) + .08 + sun * .11;
        pixels[n++] = sky[k] * light + spark;
        pixels[n++] = sky[k + 1] * light + spark + 3;
        pixels[n++] = sky[k + 2] * light + spark + 5;
        pixels[n++] = 255;
      }
    }
    lake.putImageData(image, 0, 0);
    ctx.drawImage(lake.canvas, 0, horizon, w, h - horizon);
    ctx.fillStyle = shade;
    ctx.fillRect(0, horizon, w, h - horizon);
  };
}

function grain(ctx, random) {
  const tile = layer(256, 256);
  const pixels = tile.createImageData(256, 256);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = random() < .5 ? 0 : 255;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
    pixels.data[i + 3] = round(random() * 14);
  }
  tile.putImageData(pixels, 0, 0);
  return ctx.createPattern(tile.canvas, "repeat");
}

export function daybreak(canvas) {
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  const aspect = canvas.clientWidth / canvas.clientHeight;
  const portrait = aspect < .86;
  const h = min(portrait ? 844 : 900, round(1860 / aspect)), w = round(h * aspect);
  const horizon = round(h * (portrait ? .692 : .711));
  const radius = min(w * .282, h * .182);
  const scale = min(2, 1800 / w, 1260 / h, Math.max(1, canvas.clientHeight * devicePixelRatio / h));
  canvas.width = round(w * scale);
  canvas.height = round(h * scale);
  ctx.scale(canvas.width / w, canvas.height / h);
  const sky = layer(canvas.width, horizon * scale);
  const shore = layer(canvas.width, horizon * scale);
  const noise = makeNoise(randomSequence());
  const texture = grain(ctx, randomSequence());
  sky.scale(scale, scale);
  shore.scale(scale, scale);
  drawSky(sky, w, horizon, portrait);
  drawShore(shore, w, horizon, portrait, noise);
  const reflect = makeReflection(ctx, w, h, horizon, radius, portrait, noise);
  return time => {
    const rise = 1 - (1 - min(1, time / 1.75)) ** 4;
    const y = horizon + radius * (.77 - rise * .92 - time * .033);
    ctx.drawImage(sky.canvas, 0, 0, w, horizon);
    starlight(ctx, w, horizon, portrait, time);
    haze(ctx, w / 2, y, radius * 2.5, radius * 2.5, "#99ffc358");
    haze(ctx, w / 2, y, radius * 1.48, radius * 1.48, "#d6ffbbba");
    circle(ctx, w / 2, y, radius + 1, "#e7fff4");
    circle(ctx, w / 2, y, radius, gradient(ctx, y - radius, y + radius, [
      [0, "#9afcc0"], [.33, "#d1ffc3"], [.62, "#fffbcb"], [1, "#dfffb4"],
    ]));
    for (let i = 0; i < 9; i++) {
      const x = w / 2 + sin(i * 18.4) * radius + (time - 2.4) * (3 + cos(i * 3));
      haze(ctx, x, y + radius * (.068 * i - .25), radius * (.25 + .9 * abs(sin(i * 3.1 + 1))), 3, "#e0ffd696");
    }
    ctx.drawImage(shore.canvas, 0, 0, w, horizon);
    drawBirds(ctx, w / 2, horizon, radius, portrait, time);
    reflect(time);
    ctx.fillStyle = texture;
    ctx.fillRect(0, 0, w, h);
  };
}
