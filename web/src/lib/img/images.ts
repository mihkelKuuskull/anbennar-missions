// Image decoding: DDS (DXT1/DXT3/DXT5, uncompressed 24/32-bit), TGA, and browser-native PNG/JPG.
// Everything is returned as an HTMLCanvasElement so it can be drawn and exported.

export const Images = (() => {
  type RGB = [number, number, number];
  const ctx2d = (canvas: HTMLCanvasElement) => canvas.getContext('2d')!;

  function makeCanvas(width: number, height: number, rgba: Uint8ClampedArray) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = ctx2d(canvas);
    const img = ctx.createImageData(width, height);
    img.data.set(rgba);
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  function rgb565(color: number): RGB {
    return [((color >> 11) & 31) * 255 / 31 | 0, ((color >> 5) & 63) * 255 / 63 | 0, (color & 31) * 255 / 31 | 0];
  }

  function decodeDXT(dv: DataView, off: number, width: number, height: number, kind: number) {
    const out = new Uint8ClampedArray(width * height * 4);
    const bw = Math.max(1, (width + 3) >> 2), bh = Math.max(1, (height + 3) >> 2);
    const blockSize = kind === 1 ? 8 : 16;
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let pos = off + (by * bw + bx) * blockSize;
        if (pos + blockSize > dv.byteLength) {
          continue;
        }
        const alpha = new Uint8Array(16).fill(255);
        if (kind === 3) {
          for (let i = 0; i < 8; i++) {
            const byte = dv.getUint8(pos + i);
            alpha[i * 2] = (byte & 15) * 17;
            alpha[i * 2 + 1] = (byte >> 4) * 17;
          }
          pos += 8;
        } else if (kind === 5) {
          const a0 = dv.getUint8(pos), a1 = dv.getUint8(pos + 1);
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
            bits |= BigInt(dv.getUint8(pos + 2 + i)) << BigInt(8 * i);
          }
          for (let i = 0; i < 16; i++) {
            alpha[i] = pal[Number((bits >> BigInt(3 * i)) & 7n)];
          }
          pos += 8;
        }
        const c0 = dv.getUint16(pos, true), c1 = dv.getUint16(pos + 2, true);
        const idx = dv.getUint32(pos + 4, true);
        const rgb0 = rgb565(c0), rgb1 = rgb565(c1);
        const cols: (RGB | null)[] = [rgb0, rgb1];
        if (c0 > c1 || kind !== 1) {
          cols.push([(2 * rgb0[0] + rgb1[0]) / 3 | 0, (2 * rgb0[1] + rgb1[1]) / 3 | 0, (2 * rgb0[2] + rgb1[2]) / 3 | 0]);
          cols.push([(rgb0[0] + 2 * rgb1[0]) / 3 | 0, (rgb0[1] + 2 * rgb1[1]) / 3 | 0, (rgb0[2] + 2 * rgb1[2]) / 3 | 0]);
        } else {
          cols.push([(rgb0[0] + rgb1[0]) / 2 | 0, (rgb0[1] + rgb1[1]) / 2 | 0, (rgb0[2] + rgb1[2]) / 2 | 0]);
          cols.push(null);
        }
        for (let i = 0; i < 16; i++) {
          const x = bx * 4 + (i & 3), y = by * 4 + (i >> 2);
          if (x >= width || y >= height) {
            continue;
          }
          const ci = (idx >>> (2 * i)) & 3;
          const col = cols[ci];
          const dest = (y * width + x) * 4;
          if (!col) {
            out[dest + 3] = 0;
            continue;
          }
          out[dest] = col[0]; out[dest + 1] = col[1]; out[dest + 2] = col[2];
          out[dest + 3] = kind === 1 ? 255 : alpha[i];
        }
      }
    }
    return out;
  }

  function maskShift(mask: number): [number, number] {
    if (!mask) {
      return [0, 0];
    }
    let shift = 0;
    while (!((mask >>> shift) & 1)) {
      shift++;
    }
    let bits = 0;
    while ((mask >>> (shift + bits)) & 1) {
      bits++;
    }
    return [shift, bits];
  }

  function decodeDDS(buf: ArrayBuffer) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x20534444) {
      throw new Error('Not a DDS file');
    }
    const height = dv.getUint32(12, true), width = dv.getUint32(16, true);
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
      return makeCanvas(width, height, decodeDXT(dv, off, width, height, kind));
    }
    const bpp = dv.getUint32(88, true);
    const rM = dv.getUint32(92, true), gM = dv.getUint32(96, true), bM = dv.getUint32(100, true);
    const aM = (pfFlags & 1) ? dv.getUint32(104, true) : 0;
    const [rs, rb] = maskShift(rM), [gs, gb] = maskShift(gM), [bs, bb] = maskShift(bM), [as, ab] = maskShift(aM);
    const bytes = bpp >> 3;
    const out = new Uint8ClampedArray(width * height * 4);
    const scale = (value: number, bits: number) => bits ? (bits === 8 ? value : (value * 255 / ((1 << bits) - 1)) | 0) : 0;
    for (let i = 0; i < width * height; i++) {
      const pos = off + i * bytes;
      if (pos + bytes > dv.byteLength) {
        break;
      }
      let px;
      if (bytes === 4) {
        px = dv.getUint32(pos, true);
      }
      else if (bytes === 3) {
        px = dv.getUint8(pos) | (dv.getUint8(pos + 1) << 8) | (dv.getUint8(pos + 2) << 16);
      }
      else if (bytes === 2) {
        px = dv.getUint16(pos, true);
      }
      else {
        px = dv.getUint8(pos);
      }
      const dest = i * 4;
      out[dest] = scale((px & rM) >>> rs, rb);
      out[dest + 1] = scale((px & gM) >>> gs, gb);
      out[dest + 2] = scale((px & bM) >>> bs, bb);
      out[dest + 3] = aM ? scale((px & aM) >>> as, ab) : 255;
    }
    return makeCanvas(width, height, out);
  }

  function decodeTGA(buf: ArrayBuffer) {
    const dv = new DataView(buf);
    const idLen = dv.getUint8(0), cmType = dv.getUint8(1), type = dv.getUint8(2);
    const cmLen = dv.getUint16(5, true), cmDepth = dv.getUint8(7);
    const width = dv.getUint16(12, true), height = dv.getUint16(14, true);
    const bpp = dv.getUint8(16), desc = dv.getUint8(17);
    let pos = 18 + idLen + (cmType ? cmLen * (cmDepth >> 3) : 0);
    const bytes = bpp >> 3;
    const out = new Uint8ClampedArray(width * height * 4);
    const topDown = !!(desc & 0x20);
    const put = (pixelIndex: number, pixelBytes: number[]) => {
      const x = pixelIndex % width, y0 = (pixelIndex / width) | 0;
      const y = topDown ? y0 : height - 1 - y0;
      const dest = (y * width + x) * 4;
      out[dest] = pixelBytes[2]; out[dest + 1] = pixelBytes[1]; out[dest + 2] = pixelBytes[0]; out[dest + 3] = bytes === 4 ? pixelBytes[3] : 255;
    };
    const readPx = () => {
      const pixelBytes: number[] = [];
      for (let k = 0; k < bytes; k++) {
        pixelBytes.push(dv.getUint8(pos++));
      }
      if (bytes < 3) {
        pixelBytes[1] = pixelBytes[2] = pixelBytes[0];
      }
      return pixelBytes;
    };
    if (type === 2 || type === 3) {
      for (let i = 0; i < width * height; i++) {
        put(i, readPx());
      }
    } else if (type === 10 || type === 11) {
      let i = 0;
      while (i < width * height && pos < dv.byteLength) {
        const hdr = dv.getUint8(pos++);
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
    return makeCanvas(width, height, out);
  }

  async function decodeNative(buf: ArrayBuffer, mime: string) {
    const blob = new Blob([buf], { type: mime });
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width; canvas.height = bmp.height;
    ctx2d(canvas).drawImage(bmp, 0, 0);
    return canvas;
  }

  async function decode(buf: ArrayBuffer, path: string) {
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
  function frame(canvas: HTMLCanvasElement, index: number, frames: number) {
    if (!frames || frames <= 1) {
      return canvas;
    }
    const fw = Math.floor(canvas.width / frames);
    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = fw; frameCanvas.height = canvas.height;
    ctx2d(frameCanvas).drawImage(canvas, fw * index, 0, fw, canvas.height, 0, 0, fw, canvas.height);
    return frameCanvas;
  }

  return { decode, frame };
})();
