// Minimal PNG reader (8-bit RGB/RGBA, non-interlaced) that reports whether a screenshot is blank.
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

export function decodePng(path) {
  const buf = readFileSync(path)
  let pos = 8
  let width = 0, height = 0, colorType = 0, bitDepth = 0
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9] }
    if (type === 'IDAT') idat.push(data)
    pos += 12 + len
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`unsupported PNG bitDepth ${bitDepth} colorType ${colorType}`)
  const bpp = colorType === 6 ? 4 : 3
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const pixels = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? pixels[y * stride + x - bpp] : 0
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0
      const c = x >= bpp && y > 0 ? pixels[(y - 1) * stride + x - bpp] : 0
      let v = row[x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += Math.floor((a + b) / 2)
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      pixels[y * stride + x] = v & 255
    }
  }
  return { width, height, bpp, pixels }
}

// Blank = fewer than 0.5% of sampled pixels in the content area (below the status bar,
// above the home indicator) differ from the dominant colour.
export function blankScore(path) {
  const { width, height, bpp, pixels } = decodePng(path)
  const counts = new Map()
  const samples = []
  const y0 = Math.floor(height * 0.12), y1 = Math.floor(height * 0.92)
  for (let y = y0; y < y1; y += 3) {
    for (let x = 0; x < width; x += 3) {
      const i = (y * width + x) * bpp
      const key = (pixels[i] >> 3) + ',' + (pixels[i + 1] >> 3) + ',' + (pixels[i + 2] >> 3)
      counts.set(key, (counts.get(key) || 0) + 1)
      samples.push(key)
    }
  }
  let dominant = 0
  for (const n of counts.values()) dominant = Math.max(dominant, n)
  const nonDominantRatio = 1 - dominant / samples.length
  return { width, height, colors: counts.size, nonDominantRatio: Number(nonDominantRatio.toFixed(4)), blank: nonDominantRatio < 0.005 }
}

if (process.argv[1] && process.argv[1].endsWith('png-blank.mjs') && process.argv[2]) {
  console.log(JSON.stringify(blankScore(process.argv[2])))
}
