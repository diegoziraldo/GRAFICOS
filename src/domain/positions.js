// Valuación de posiciones abiertas (estado a hoy, no depende del período).
//  · Costo en USD: el de cada compra con SU CCL (engine.js, investedUSD).
//  · Valor en USD = cantidad × precio de hoy en ARS ÷ CCL de hoy.
//    Es lo que obtendrías vendiendo hoy y convirtiendo al CCL de referencia (sin comisión de venta).
//  · Si falta el precio, el CCL de hoy o el CCL de alguna compra, ese dato queda en null:
//    no se estima ni se mezcla con el resto.
import { daysBetween } from './asset.js'

export function consolidateByTicker(open) {
  const m = new Map()
  for (const p of open) {
    const g = m.get(p.ticker) || { key: p.ticker, ticker: p.ticker, assetType: p.assetType, portfolioIds: [], qty: 0, invested: 0, investedUSD: 0, openDate: null }
    g.qty += p.qty; g.invested += p.invested
    g.investedUSD = g.investedUSD == null || p.investedUSD == null ? null : g.investedUSD + p.investedUSD
    g.openDate = !g.openDate || (p.openDate && p.openDate < g.openDate) ? p.openDate : g.openDate
    if (!g.portfolioIds.includes(p.portfolioId)) g.portfolioIds.push(p.portfolioId)
    m.set(p.ticker, g)
  }
  return [...m.values()].map((g) => ({ ...g, avgCost: g.qty > 0 ? g.invested / g.qty : 0 }))
}

export function valueRow(p, price, ccl, today) {
  const hasPrice = price != null && price > 0
  const valueARS = hasPrice ? p.qty * price : null
  const pnlARS = hasPrice ? valueARS - p.invested : null
  const valueUSD = hasPrice && ccl > 0 ? valueARS / ccl : null
  const hasUSD = valueUSD != null && p.investedUSD != null && p.investedUSD > 0
  const pnlUSD = hasUSD ? valueUSD - p.investedUSD : null
  return {
    ...p, price: hasPrice ? price : null, valueARS, pnlARS,
    pctARS: hasPrice && p.invested > 0 ? pnlARS / p.invested : null,
    valueUSD, pnlUSD, pctUSD: hasUSD ? pnlUSD / p.investedUSD : null, hasUSD,
    cclBuy: p.investedUSD > 0 ? p.invested / p.investedUSD : null, // CCL efectivo de compra (incluye comisiones)
    daysOpen: p.openDate && today ? daysBetween(p.openDate, today) : null,
  }
}

export function valuePositions(list, priceOf, ccl, today) {
  const rows = list.map((p) => valueRow(p, priceOf(p.ticker)?.price ?? null, ccl, today))
  const sumV = rows.reduce((a, r) => a + (r.valueUSD ?? 0), 0)
  return rows.map((r) => ({ ...r, weight: r.valueUSD != null && sumV > 0 ? r.valueUSD / sumV : null }))
}

// Los totales en USD usan solo posiciones con precio, CCL de hoy y CCL de compra:
// así valor y costo se comparan sobre el mismo conjunto.
export function positionTotals(rows, ccl) {
  const usd = rows.filter((r) => r.hasUSD), ars = rows.filter((r) => r.price != null)
  const s = (a, k) => a.reduce((x, r) => x + r[k], 0)
  const investedUSD = s(usd, 'investedUSD'), valueUSD = s(usd, 'valueUSD')
  const investedARS = s(ars, 'invested'), valueARS = s(ars, 'valueARS')
  const w = rows.filter((r) => r.daysOpen != null)
  const wInv = s(w, 'invested')
  const ranked = [...usd].sort((a, b) => b.pctUSD - a.pctUSD)
  const allInvested = s(rows.filter((r) => r.investedUSD > 0), 'invested'), allUSD = s(rows.filter((r) => r.investedUSD > 0), 'investedUSD')
  const cclBuyAvg = allUSD > 0 ? allInvested / allUSD : null
  return {
    count: rows.length, priced: ars.length, usdOk: usd.length,
    noPrice: rows.filter((r) => r.price == null).map((r) => r.ticker),
    noBuyCcl: rows.filter((r) => r.price != null && r.investedUSD == null).map((r) => r.ticker),
    investedUSD, valueUSD, pnlUSD: valueUSD - investedUSD, pctUSD: investedUSD > 0 ? (valueUSD - investedUSD) / investedUSD : null,
    investedARS, valueARS, pnlARS: valueARS - investedARS, pctARS: investedARS > 0 ? (valueARS - investedARS) / investedARS : null,
    cclBuyAvg, cclVsBuy: cclBuyAvg && ccl > 0 ? ccl / cclBuyAvg - 1 : null,
    best: ranked[0] ?? null, worst: ranked.length > 1 ? ranked[ranked.length - 1] : null,
    avgDays: wInv > 0 ? w.reduce((a, r) => a + r.daysOpen * r.invested, 0) / wInv : null, // ponderada por capital
  }
}

// Búsqueda: acepta varios activos separados por coma, espacio o punto y coma ("aapl, nvda").
export const parseQuery = (q) => String(q ?? '').toUpperCase().split(/[\s,;]+/).filter(Boolean)
export const matchesQuery = (ticker, terms) => !terms.length || terms.some((t) => String(ticker).toUpperCase().includes(t))

// Sector de cada activo: el más usado en tus operaciones (ignora "General").
export function sectorMapFromTrades(trades) {
  const c = new Map()
  for (const t of trades) { if (!t.sector || t.sector === 'General') continue; const m = c.get(t.ticker) || new Map(); m.set(t.sector, (m.get(t.sector) || 0) + 1); c.set(t.ticker, m) }
  return new Map([...c].map(([tk, m]) => [tk, [...m].sort((a, b) => b[1] - a[1])[0][0]]))
}
