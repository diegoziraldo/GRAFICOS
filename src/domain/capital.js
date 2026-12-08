// Evolución del capital en posiciones abiertas, A COSTO (costo promedio de lo que sigue en cartera).
// No es patrimonio ni incluye ganancias o pérdidas no realizadas: es cuánta plata tenés puesta en
// posiciones abiertas en cada momento. Sale del mismo motor contable que el resto (engine.timeline).
// Cada posición: [cartera, ticker, tipo, costo ARS, costo USD | null si falta algún CCL].
import { periodKey } from './metrics.js'
import { daysBetween } from './asset.js'

function agg(pos, keyFn) {
  let ars = 0, usd = 0, missing = 0
  const groups = new Map()
  for (const e of pos) {
    ars += e[3]
    if (e[4] == null) missing++; else usd += e[4]
    if (keyFn) { const k = keyFn(e); const g = groups.get(k) || { ars: 0, usd: 0 }; g.ars += e[3]; g.usd += e[4] ?? 0; groups.set(k, g) }
  }
  return { ars, usd, missing, groups, count: pos.length }
}

// Puntos de una serie escalonada: el valor de cada punto se mantiene hasta el siguiente.
export function capitalPoints(timeline, { passes = () => true, keyFn = null, from = null, to = null, today }) {
  if (!timeline.length) return []
  const snaps = timeline.map((s) => ({ date: s.date, pos: s.positions.filter(passes) }))
  const end = to && to < today ? to : today
  const startDate = from && from > snaps[0].date ? from : snaps[0].date
  if (startDate > end) return []
  const stateAt = (d) => { let last = null; for (const s of snaps) { if (s.date <= d) last = s; else break } return last }
  const points = [{ date: startDate, ...agg(stateAt(startDate)?.pos ?? [], keyFn) }]
  for (const s of snaps) if (s.date > startDate && s.date <= end) points.push({ date: s.date, ...agg(s.pos, keyFn) })
  const last = points[points.length - 1]
  if (last.date < end) points.push({ ...last, date: end })
  return points
}

export function capitalStats(points, cur) {
  if (!points.length) return null
  const val = (p) => (cur === 'USD' ? p.usd : p.ars)
  const start = points[0], endP = points[points.length - 1]
  let peak = start
  for (const p of points) if (val(p) > val(peak)) peak = p
  let w = 0, days = 0
  for (let i = 0; i < points.length - 1; i++) { const d = daysBetween(points[i].date, points[i + 1].date); w += val(points[i]) * d; days += d }
  return {
    start: val(start), end: val(endP), change: val(endP) - val(start), changePct: val(start) > 0 ? val(endP) / val(start) - 1 : null,
    peak: val(peak), peakDate: peak.date, avg: days > 0 ? w / days : val(start),
    usdMissing: Math.max(...points.map((p) => p.missing)), positions: endP.count, startDate: start.date, endDate: endP.date,
  }
}

// Compras y ventas del período (importes brutos, sin comisión). En USD solo cuentan operaciones con CCL.
export function flowsByPeriod(trades, cur, group) {
  const m = new Map(); let skipped = 0
  for (const t of trades) {
    const amt = t.quantity * t.price
    const v = cur === 'USD' ? (t.ccl ? amt / t.ccl : null) : amt
    if (v == null) { skipped++; continue }
    const k = periodKey(t.date, group)
    const g = m.get(k) || { key: k, buys: 0, sells: 0 }
    g[t.operation === 'COMPRA' ? 'buys' : 'sells'] += v
    m.set(k, g)
  }
  const rows = [...m.values()].sort((a, b) => (a.key < b.key ? -1 : 1))
  return { rows, skipped, buys: rows.reduce((a, r) => a + r.buys, 0), sells: rows.reduce((a, r) => a + r.sells, 0) }
}
