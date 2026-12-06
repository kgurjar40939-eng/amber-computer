import { DeliveryChecker, makeLiveDataset } from '../../src/agent/liveFeed'
const t0 = Date.now()
const { poLines, stream } = makeLiveDataset()
const checker = new DeliveryChecker(poLines)
let tp = 0, fp = 0, fn = 0, tn = 0
const byIssue: Record<string, number> = {}
const misses: string[] = []
for (const d of stream) {
  const flags = checker.check(d)
  const flagged = flags.length > 0
  const planted = d.planted_issue !== 'none'
  byIssue[d.planted_issue] = (byIssue[d.planted_issue] ?? 0) + 1
  if (flagged && planted) tp++; else if (flagged && !planted) { fp++; if (misses.length < 6) misses.push(`FP #${d.seq} ${flags.map((f) => f.issue + ': ' + f.detail).join('; ')}`) } else if (!flagged && planted) { fn++; if (misses.length < 6) misses.push(`FN #${d.seq} planted ${d.planted_issue}`) } else tn++
}
console.log(`rows ${stream.length}, PO lines ${poLines.length}, ${Date.now() - t0} ms; planted: ${JSON.stringify(byIssue)}`)
console.log(`flags match labels: TP ${tp}, FP ${fp}, FN ${fn}, TN ${tn}`)
console.log(misses.join('\n'))
console.log('first rows:', JSON.stringify(stream.slice(0, 2)))
