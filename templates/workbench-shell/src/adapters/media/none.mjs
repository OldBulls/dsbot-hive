import fs from 'node:fs';

export function probeImageSize(absPath) {
  let fd;
  try {
    fd = fs.openSync(absPath, 'r');
    const st = fs.fstatSync(fd);
    const readLen = Math.min(st.size, 65536);
    if (readLen < 12) return null;
    const buf = Buffer.alloc(readLen);
    fs.readSync(fd, buf, 0, readLen, 0);

    // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width@16, height@20
    if (
      buf.length >= 24 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: 'png' };
    }

    // WebP: RIFF....WEBP
    if (
      buf.length >= 30 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    ) {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X' && buf.length >= 30) {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { width: w, height: h, format: 'webp' };
      }
      if (chunk === 'VP8L' && buf.length >= 25) {
        const bits = buf.readUInt32LE(21);
        const w = (bits & 0x3fff) + 1;
        const h = ((bits >> 14) & 0x3fff) + 1;
        return { width: w, height: h, format: 'webp' };
      }
      if (chunk === 'VP8 ' && buf.length >= 30) {
        const w = buf.readUInt16LE(26) & 0x3fff;
        const h = buf.readUInt16LE(28) & 0x3fff;
        return { width: w, height: h, format: 'webp' };
      }
    }

    // JPEG: FF D8
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let off = 2;
      while (off + 4 < buf.length) {
        if (buf[off] !== 0xff) {
          off += 1;
          continue;
        }
        while (off < buf.length && buf[off] === 0xff) off += 1;
        if (off >= buf.length) break;
        const marker = buf[off];
        off += 1;
        if (marker === 0xd9 || marker === 0xda) break;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (off + 2 > buf.length) break;
        const segLen = buf.readUInt16BE(off);
        if (segLen < 2) break;
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          if (off + 7 <= buf.length) {
            const h = buf.readUInt16BE(off + 3);
            const w = buf.readUInt16BE(off + 5);
            return { width: w, height: h, format: 'jpeg' };
          }
          break;
        }
        off += segLen;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

export function scanMp4Faststart(absPath) {
  let fd;
  try {
    fd = fs.openSync(absPath, 'r');
    const st = fs.fstatSync(fd);
    const fileSize = st.size;
    let offset = 0;
    let moovOffset = null;
    let mdatOffset = null;
    const headerBuf = Buffer.alloc(16);

    for (let i = 0; i < 64 && offset + 8 <= fileSize; i += 1) {
      const n = fs.readSync(fd, headerBuf, 0, Math.min(16, fileSize - offset), offset);
      if (n < 8) break;
      const size32 = headerBuf.readUInt32BE(0);
      const boxType = headerBuf.toString('ascii', 4, 8);

      let boxSize;
      if (size32 === 0) {
        boxSize = fileSize - offset;
      } else if (size32 === 1) {
        if (n < 16) break;
        const big = headerBuf.readBigUInt64BE(8);
        if (big < 16n) break;
        boxSize = Number(big);
      } else if (size32 < 8) {
        break;
      } else {
        boxSize = size32;
      }

      if (boxType === 'moov' && moovOffset === null) moovOffset = offset;
      if (boxType === 'mdat' && mdatOffset === null) mdatOffset = offset;
      if (moovOffset !== null && mdatOffset !== null) break;
      if (boxSize <= 0) break;
      offset += boxSize;
    }

    return { moovOffset, mdatOffset };
  } catch {
    return { moovOffset: null, mdatOffset: null };
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

export class NoneMediaProbeAdapter {
  constructor() {
    this.mode = 'none';
  }

  resolve() {
    return { ok: false, status: 'not_installed', path: null, detectedPath: null, source: 'none' };
  }

  available() {
    return false;
  }

  reason() {
    return 'not_installed';
  }

  binPath() {
    return null;
  }

  async probeVideo() {
    return null;
  }

  probeImage(absPath) {
    return probeImageSize(absPath);
  }

  scanFaststart(absPath) {
    return scanMp4Faststart(absPath);
  }
}
