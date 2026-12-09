// Image decoding: DDS (DXT1/DXT3/DXT5, uncompressed 24/32-bit), TGA, and browser-native PNG/JPG.
// Everything is returned as an HTMLCanvasElement so it can be drawn and exported.

export const Images = (() => {
  type RGB = [number, number, number];
  const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d')!;

  function makeCanvas(w: number, h: number, rgba: Uint8ClampedArray): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = ctx2d(c);
    const img = ctx.createImageData(w, h);
    img.data.set(rgba);
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function rgb565(c: number): RGB {
    return [((c >> 11) & 31) * 255 / 31 | 0, ((c >> 5) & 63) * 255 / 63 | 0, (c & 31) * 255 / 31 | 0];
  }

  function decodeDXT(dv: DataView, off: number, w: number, h: number, kind: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(w * h * 4);
    const bw = Math.max(1, (w + 3) >> 2), bh = Math.max(1, (h + 3) >> 2);
    const blockSize = kind === 1 ? 8 : 16;
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let p = off + (by * bw + bx) * blockSize;
        if (p + blockSize > dv.byteLength) {
          continue;
        }
        const alpha = new Uint8Array(16).fill(255);
        if (kind === 3) {
          for (let i = 0; i < 8; i++) {
            const b = dv.getUint8(p + i);
            alpha[i * 2] = (b & 15) * 17;
            alpha[i * 2 + 1] = (b >> 4) * 17;
          }
          p += 8;
        } else if (kind === 5) {
          const a0 = dv.getUint8(p), a1 = dv.getUint8(p + 1);
          const pal = [a0, a1];
          if (a0 > a1) {
            for (let i = 1; i <= 6; i++) {
              pal.push(((7 - i) * a0 + i * a1) / 7 | 0);
            }
          }
          else {
            for (let i = 1; i <= 4; i++) {
              pal.push(((5 - i) * a0 + i * a1) / 5 | 0);
            }
            pal.push(0, 255);
          }
          // 48 bits of 3-bit indices
          let bits = 0n;
          for (let i = 0; i < 6; i++) {
            bits |= BigInt(dv.getUint8(p + 2 + i)) << BigInt(8 * i);
          }
          for (let i = 0; i < 16; i++) {
            alpha[i] = pal[Number((bits >> BigInt(3 * i)) & 7n)];
          }
          p += 8;
        }
        const c0 = dv.getUint16(p, true), c1 = dv.getUint16(p + 2, true);
        const idx = dv.getUint32(p + 4, true);
        const a = rgb565(c0), b = rgb565(c1);
        const cols: (RGB | null)[] = [a, b];
        if (c0 > c1 || kind !== 1) {
          cols.push([(2 * a[0] + b[0]) / 3 | 0, (2 * a[1] + b[1]) / 3 | 0, (2 * a[2] + b[2]) / 3 | 0]);
          cols.push([(a[0] + 2 * b[0]) / 3 | 0, (a[1] + 2 * b[1]) / 3 | 0, (a[2] + 2 * b[2]) / 3 | 0]);
        } else {
          cols.push([(a[0] + b[0]) / 2 | 0, (a[1] + b[1]) / 2 | 0, (a[2] + b[2]) / 2 | 0]);
          cols.push(null);
        }
        for (let i = 0; i < 16; i++) {
          const x = bx * 4 + (i & 3), y = by * 4 + (i >> 2);
          if (x >= w || y >= h) {
            continue;
          }
          const ci = (idx >>> (2 * i)) & 3;
          const col = cols[ci];
          const o = (y * w + x) * 4;
          if (!col) {
            out[o + 3] = 0;
            continue;
          }
          out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2];
          out[o + 3] = kind === 1 ? 255 : alpha[i];
        }
      }
    }
    return out;
  }

  function maskShift(m: number): [number, number] {
    if (!m) {
      return [0, 0];
    }
    let s = 0;
    while (!((m >>> s) & 1)) {
      s++;
    }
    let bits = 0;
    while ((m >>> (s + bits)) & 1) {
      bits++;
    }
    return [s, bits];
  }

  function decodeDDS(buf: ArrayBuffer): HTMLCanvasElement {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x20534444) {
      throw new Error('Not a DDS file');
    }
    const h = dv.getUint32(12, true), w = dv.getUint32(16, true);
    const pfFlags = dv.getUint32(80, true);
    const fourCC = String.fromCharCode(dv.getUint8(84), dv.getUint8(85), dv.getUint8(86), dv.getUint8(87));
    let off = 128;
    if (pfFlags & 4) {
      let kind = ({ DXT1: 1, DXT3: 3, DXT5: 5, DXT2: 3, DXT4: 5 } as Record<string, number>)[fourCC];
      if (fourCC === 'DX10') {
        off += 20;
        kind = 5;
      }
      if (!kind) {
        throw new Error('Unsupported DDS format ' + fourCC);
      }
      return makeCanvas(w, h, decodeDXT(dv, off, w, h, kind));
    }
    const bpp = dv.getUint32(88, true);
    const rM = dv.getUint32(92, true), gM = dv.getUint32(96, true), bM = dv.getUint32(100, true);
    const aM = (pfFlags & 1) ? dv.getUint32(104, true) : 0;
    const [rs, rb] = maskShift(rM), [gs, gb] = maskShift(gM), [bs, bb] = maskShift(bM), [as, ab] = maskShift(aM);
    const bytes = bpp >> 3;
    const out = new Uint8ClampedArray(w * h * 4);
    const scale = (v: number, bits: number) => bits ? (bits === 8 ? v : (v * 255 / ((1 << bits) - 1)) | 0) : 0;
    for (let i = 0; i < w * h; i++) {
      const p = off + i * bytes;
      if (p + bytes > dv.byteLength) {
        break;
      }
      let px;
      if (bytes === 4) {
        px = dv.getUint32(p, true);
      }
      else if (bytes === 3) {
        px = dv.getUint8(p) | (dv.getUint8(p + 1) << 8) | (dv.getUint8(p + 2) << 16);
      }
      else if (bytes === 2) {
        px = dv.getUint16(p, true);
      }
      else {
        px = dv.getUint8(p);
      }
      const o = i * 4;
      out[o] = scale((px & rM) >>> rs, rb);
      out[o + 1] = scale((px & gM) >>> gs, gb);
      out[o + 2] = scale((px & bM) >>> bs, bb);
      out[o + 3] = aM ? scale((px & aM) >>> as, ab) : 255;
    }
    return makeCanvas(w, h, out);
  }

  function decodeTGA(buf: ArrayBuffer): HTMLCanvasElement {
    const dv = new DataView(buf);
    const idLen = dv.getUint8(0), cmType = dv.getUint8(1), type = dv.getUint8(2);
    const cmLen = dv.getUint16(5, true), cmDepth = dv.getUint8(7);
    const w = dv.getUint16(12, true), h = dv.getUint16(14, true);
    const bpp = dv.getUint8(16), desc = dv.getUint8(17);
    let p = 18 + idLen + (cmType ? cmLen * (cmDepth >> 3) : 0);
    const bytes = bpp >> 3;
    const out = new Uint8ClampedArray(w * h * 4);
    const topDown = !!(desc & 0x20);
    const put = (i: number, b: number[]) => {
      const x = i % w, y0 = (i / w) | 0;
      const y = topDown ? y0 : h - 1 - y0;
      const o = (y * w + x) * 4;
      out[o] = b[2]; out[o + 1] = b[1]; out[o + 2] = b[0]; out[o + 3] = bytes === 4 ? b[3] : 255;
    };
    const readPx = () => { const b: number[] = []; for (let k = 0; k < bytes; k++) {
      b.push(dv.getUint8(p++));
    } if (bytes < 3) {
      b[1] = b[2] = b[0];
    } return b; };
    if (type === 2 || type === 3) {
      for (let i = 0; i < w * h; i++) {
        put(i, readPx());
      }
    } else if (type === 10 || type === 11) {
      let i = 0;
      while (i < w * h && p < dv.byteLength) {
        const hdr = dv.getUint8(p++);
        const count = (hdr & 0x7f) + 1;
        if (hdr & 0x80) {
          const px = readPx();
          for (let k = 0; k < count; k++) {
            put(i++, px);
          }
        }
        else {
          for (let k = 0; k < count; k++) {
            put(i++, readPx());
          }
        }
      }
    } else {
      throw new Error('Unsupported TGA type ' + type);
    }
    return makeCanvas(w, h, out);
  }

  async function decodeNative(buf: ArrayBuffer, mime: string): Promise<HTMLCanvasElement> {
    const blob = new Blob([buf], { type: mime });
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    ctx2d(c).drawImage(bmp, 0, 0);
    return c;
  }

  /** Decode an image file's bytes; `path` gives the format by its extension */
  async function decode(buf: ArrayBuffer, path: string): Promise<HTMLCanvasElement> {
    const ext = path.toLowerCase().split('.').pop();
    if (ext === 'dds') {
      return decodeDDS(buf);
    }
    if (ext === 'tga') {
      return decodeTGA(buf);
    }
    if (ext === 'png') {
      return decodeNative(buf, 'image/png');
    }
    if (ext === 'jpg' || ext === 'jpeg') {
      return decodeNative(buf, 'image/jpeg');
    }
    // unknown: sniff
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) === 0x20534444) {
      return decodeDDS(buf);
    }
    return decodeNative(buf, 'image/png');
  }

  // Cut one frame out of a horizontal sprite strip
  function frame(canvas: HTMLCanvasElement, index: number, frames: number): HTMLCanvasElement {
    if (!frames || frames <= 1) {
      return canvas;
    }
    const fw = Math.floor(canvas.width / frames);
    const c = document.createElement('canvas');
    c.width = fw; c.height = canvas.height;
    ctx2d(c).drawImage(canvas, fw * index, 0, fw, canvas.height, 0, 0, fw, canvas.height);
    return c;
  }

  return { decode, frame };
})();
