// Packs PNG images into one Windows .ico file (PNG-in-ICO, supported since Windows Vista).

/**
 * @param {{ size: number, png: Buffer }[]} images
 * @returns {Buffer}
 */
export function buildIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // 1 = icon
  header.writeUInt16LE(images.length, 4)

  const directory = Buffer.alloc(16 * images.length)
  let offset = header.length + directory.length
  images.forEach(({ size, png }, i) => {
    const o = i * 16
    directory[o] = size >= 256 ? 0 : size // 0 means 256
    directory[o + 1] = size >= 256 ? 0 : size
    directory[o + 2] = 0 // colour palette
    directory[o + 3] = 0 // reserved
    directory.writeUInt16LE(1, o + 4) // colour planes
    directory.writeUInt16LE(32, o + 6) // bits per pixel
    directory.writeUInt32LE(png.length, o + 8)
    directory.writeUInt32LE(offset, o + 12)
    offset += png.length
  })

  return Buffer.concat([header, directory, ...images.map((i) => i.png)])
}
