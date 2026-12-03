/**
 * Gera os ícones do PWA a partir da arte oficial (public/brand/anticalote-logo.png).
 * A arte é um sticker com "Anti" branco, então fica sobre um fundo navy.
 *
 * Uso: npm run icons
 */
import { deflateSync, inflateSync } from "node:zlib";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const SOURCE = "public/brand/anticalote-logo.png";
const NAVY_TOP = [29, 41, 64];
const NAVY_BOTTOM = [11, 18, 32];

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([length, typeAndData, crc]);
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Decodifica PNG 8 bits, sem entrelaçamento, RGB ou RGBA. */
function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error("PNG inválido");
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idat = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const bitDepth = data[8];
      colorType = data[9];
      const interlace = data[12];
      if (bitDepth !== 8) throw new Error(`Bit depth ${bitDepth} não suportado`);
      if (colorType !== 6 && colorType !== 2) {
        throw new Error(`Color type ${colorType} não suportado`);
      }
      if (interlace !== 0) throw new Error("PNG entrelaçado não suportado");
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
  }

  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  const pixels = Buffer.alloc(width * height * 4);
  let previous = Buffer.alloc(stride);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const current = Buffer.alloc(stride);

    for (let i = 0; i < stride; i += 1) {
      const left = i >= channels ? current[i - channels] : 0;
      const up = previous[i];
      const upLeft = i >= channels ? previous[i - channels] : 0;
      let value = line[i];

      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) value += paeth(left, up, upLeft);

      current[i] = value & 0xff;
    }

    for (let x = 0; x < width; x += 1) {
      const source = x * channels;
      const target = (y * width + x) * 4;
      pixels[target] = current[source];
      pixels[target + 1] = current[source + 1];
      pixels[target + 2] = current[source + 2];
      pixels[target + 3] = channels === 4 ? current[source + 3] : 255;
    }

    previous = current;
  }

  return { width, height, pixels };
}

function trimTransparent(image) {
  const { width, height, pixels } = image;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] > 8) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }

  const w = right - left + 1;
  const h = bottom - top + 1;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    pixels.copy(
      out,
      y * w * 4,
      ((y + top) * width + left) * 4,
      ((y + top) * width + left + w) * 4,
    );
  }

  // Maior distância entre o centro da caixa e um pixel visível. Serve para
  // encaixar a arte inteira dentro do círculo seguro do ícone maskable,
  // aproveitando o tamanho máximo sem cortar as pontas do adesivo.
  const cx = w / 2;
  const cy = h / 2;
  let maxRadius = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (out[(y * w + x) * 4 + 3] > 8) {
        const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (distance > maxRadius) maxRadius = distance;
      }
    }
  }

  return { width: w, height: h, pixels: out, maxRadius };
}

/** Redimensiona com média de área (bom para reduzir) ou bilinear (ampliar). */
function resample(image, targetW, targetH) {
  const { width, height, pixels } = image;
  const out = Buffer.alloc(targetW * targetH * 4);

  if (targetW <= width && targetH <= height) {
    for (let y = 0; y < targetH; y += 1) {
      const y0 = Math.floor((y * height) / targetH);
      const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / targetH));
      for (let x = 0; x < targetW; x += 1) {
        const x0 = Math.floor((x * width) / targetW);
        const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / targetW));
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        let count = 0;

        for (let sy = y0; sy < y1; sy += 1) {
          for (let sx = x0; sx < x1; sx += 1) {
            const index = (sy * width + sx) * 4;
            const alpha = pixels[index + 3] / 255;
            r += pixels[index] * alpha;
            g += pixels[index + 1] * alpha;
            b += pixels[index + 2] * alpha;
            a += alpha;
            count += 1;
          }
        }

        const target = (y * targetW + x) * 4;
        const alpha = a / count;
        if (alpha > 0) {
          out[target] = Math.round(r / a);
          out[target + 1] = Math.round(g / a);
          out[target + 2] = Math.round(b / a);
        }
        out[target + 3] = Math.round(alpha * 255);
      }
    }

    return { width: targetW, height: targetH, pixels: out };
  }

  for (let y = 0; y < targetH; y += 1) {
    const sy = ((y + 0.5) * height) / targetH - 0.5;
    const y0 = Math.max(0, Math.floor(sy));
    const y1 = Math.min(height - 1, y0 + 1);
    const fy = Math.min(1, Math.max(0, sy - y0));

    for (let x = 0; x < targetW; x += 1) {
      const sx = ((x + 0.5) * width) / targetW - 0.5;
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(width - 1, x0 + 1);
      const fx = Math.min(1, Math.max(0, sx - x0));

      const index = (yy, xx) => (yy * width + xx) * 4;
      const a = index(y0, x0);
      const b = index(y0, x1);
      const c = index(y1, x0);
      const d = index(y1, x1);
      const target = (y * targetW + x) * 4;

      for (let channel = 0; channel < 4; channel += 1) {
        const top = pixels[a + channel] * (1 - fx) + pixels[b + channel] * fx;
        const bottom = pixels[c + channel] * (1 - fx) + pixels[d + channel] * fx;
        out[target + channel] = Math.round(top * (1 - fy) + bottom * fy);
      }
    }
  }

  return { width: targetW, height: targetH, pixels: out };
}

function encodePng(width, height, pixels) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    raw[offset] = 0;
    offset += 1;
    pixels.copy(raw, offset, y * width * 4, (y + 1) * width * 4);
    offset += width * 4;
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Aplica cantos arredondados com antialiasing (SDF de retângulo arredondado).
 * `radius` é o raio em pixels do ícone.
 */
function applyRoundedMask(pixels, size, radius) {
  const half = size / 2;
  const inner = half - radius;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const qx = Math.abs(x + 0.5 - half) - inner;
      const qy = Math.abs(y + 0.5 - half) - inner;
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const inside = Math.min(Math.max(qx, qy), 0);
      const distance = outside + inside - radius;
      const coverage = Math.min(1, Math.max(0, 0.5 - distance));
      const index = (y * size + x) * 4 + 3;
      pixels[index] = Math.round(pixels[index] * coverage);
    }
  }
}

function buildIcon(logo, size, options = {}) {
  const {
    paddingRatio = 0.07,
    radiusRatio = 0,
    // "box" encaixa a arte na área com padding; "circle" usa o círculo seguro
    // do ícone maskable (80% do ícone) e ignora o padding.
    fit = "box",
    circleRatio = 0.79,
  } = options;

  let scale;
  if (fit === "circle") {
    scale = (size * circleRatio) / 2 / logo.maxRadius;
  } else {
    const padding = size * paddingRatio;
    const available = size - padding * 2;
    scale = Math.min(available / logo.width, available / logo.height);
  }

  const drawW = Math.max(1, Math.round(logo.width * scale));
  const drawH = Math.max(1, Math.round(logo.height * scale));
  const scaled = resample(logo, drawW, drawH);
  const left = Math.floor((size - drawW) / 2);
  const top = Math.floor((size - drawH) / 2);

  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const t = y / (size - 1);
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        pixels[index + channel] = Math.round(
          NAVY_TOP[channel] + (NAVY_BOTTOM[channel] - NAVY_TOP[channel]) * t,
        );
      }
      pixels[index + 3] = 255;
    }
  }

  for (let y = 0; y < drawH; y += 1) {
    for (let x = 0; x < drawW; x += 1) {
      const sx = x + left;
      const sy = y + top;
      if (sx < 0 || sy < 0 || sx >= size || sy >= size) continue;

      const source = (y * drawW + x) * 4;
      const target = (sy * size + sx) * 4;
      const alpha = scaled.pixels[source + 3] / 255;
      if (alpha === 0) continue;

      for (let channel = 0; channel < 3; channel += 1) {
        pixels[target + channel] = Math.round(
          scaled.pixels[source + channel] * alpha +
            pixels[target + channel] * (1 - alpha),
        );
      }
      pixels[target + 3] = 255;
    }
  }

  if (radiusRatio > 0) {
    applyRoundedMask(pixels, size, size * radiusRatio);
  }

  return encodePng(size, size, pixels);
}

const logo = trimTransparent(decodePng(await readFile(SOURCE)));

const targets = [
  // Ícones "any": cantos arredondados e logo grande, usados na instalação
  // pelo Windows/desktop e como fallback.
  { file: "public/icons/icon-192.png", size: 192, paddingRatio: 0.07, radiusRatio: 0.225 },
  { file: "public/icons/icon-512.png", size: 512, paddingRatio: 0.07, radiusRatio: 0.225 },
  // Maskable: fundo quadrado e arte inteira dentro do círculo seguro (80%),
  // sem raspar as bordas do adesivo no recorte do Android.
  { file: "public/icons/icon-512-maskable.png", size: 512, fit: "circle", circleRatio: 0.79 },
  // iOS aplica a própria máscara arredondada; o arquivo precisa ser opaco.
  { file: "public/icons/apple-touch-icon.png", size: 180, paddingRatio: 0.08 },
  { file: "public/favicon-32.png", size: 32, paddingRatio: 0.06, radiusRatio: 0.225 },
];

await mkdir("public/icons", { recursive: true });

for (const { file, size, ...options } of targets) {
  await writeFile(file, buildIcon(logo, size, options));
  console.log(`gerado ${file} (${size}x${size})`);
}
