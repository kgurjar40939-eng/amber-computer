import { describe, expect, it } from 'vitest'
import { DeliveryChecker, makeLiveDataset } from '../src/agent/liveFeed'

// The live monitor's dataset and checks: the flags must agree with the planted labels on every row.

describe('live monitor', () => {
  it('is the same on every run (fixed seed)', () => {
    expect(JSON.stringify(makeLiveDataset(500).stream)).toBe(JSON.stringify(makeLiveDataset(500).stream))
  })

  it('flags exactly the deliveries that have a planted problem, with the right kind', () => {
    const { poLines, stream } = makeLiveDataset()
    const checker = new DeliveryChecker(poLines)
    let planted = 0
    for (const d of stream) {
      const flags = checker.check(d)
      if (d.planted_issue === 'none') expect(flags, `delivery #${d.seq}`).toEqual([])
      else {
        planted++
        expect(flags.map((f) => f.issue), `delivery #${d.seq}`).toContain(d.planted_issue)
        expect(flags.every((f) => f.source.length > 0)).toBe(true)
      }
    }
    expect(stream).toHaveLength(20_000)
    expect(planted).toBeGreaterThan(1000)
  })
})
