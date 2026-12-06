import { describe, expect, it } from 'vitest'
import { buildIco } from '../scripts/ico.mjs'

describe('buildIco', () => {
  it('writes a valid directory with correct offsets and the 256-px size encoded as 0', () => {
    const a = Buffer.from('aaaa')
    const b = Buffer.from('bbbbbb')
    const ico = buildIco([
      { size: 16, png: a },
      { size: 256, png: b },
    ])
    expect(ico.readUInt16LE(2)).toBe(1) // icon type
    expect(ico.readUInt16LE(4)).toBe(2) // entry count
    // Each 16-byte entry: width, height, colours, reserved, planes(2), bpp(2), size(4), offset(4).
    expect(ico[6]).toBe(16) // first entry width
    expect(ico[22]).toBe(0) // second entry width: 256 is stored as 0
    expect(ico.readUInt32LE(14)).toBe(a.length) // first entry size
    expect(ico.readUInt32LE(18)).toBe(38) // first image starts after header + 2 entries
    expect(ico.readUInt32LE(30)).toBe(b.length)
    expect(ico.readUInt32LE(34)).toBe(38 + a.length)
    expect(ico.subarray(38, 42).toString()).toBe('aaaa')
    expect(ico.length).toBe(38 + a.length + b.length)
  })
})
