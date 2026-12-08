// Seguimiento: cruza alertas, watchlist y checklist con lo que tenés en cartera.
//  · Las alertas guardan un nivel en USD del activo SUBYACENTE (EE. UU.).
//  · Para compararlo se estima el precio del subyacente a partir del CEDEAR:
//        precio USD ≈ precio CEDEAR en ARS ÷ CCL × ratio   (ratio = CEDEARs por acción, de tus posiciones registradas)
//    Es una ESTIMACIÓN (precio con demora y CCL de referencia): sirve para ver cuánto falta, no para operar.
import { daysBetween } from './asset.js'

export const ALERT_LABEL = { IN: 'Entrada', TARGET: 'Objetivo', STOP_LOSS: 'Stop loss' }

export const impliedUnderlying = (priceARS, ccl, ratio) => (priceARS > 0 && ccl > 0 && ratio > 0 ? (priceARS / ccl) * ratio : null)

// Puntaje del checklist = peso de los indicadores marcados ÷ peso total.
export function checklistScore(indicators) {
  const list = indicators || []
  const total = list.reduce((a, i) => a + (Number(i.weight) || 0), 0)
  const done = list.reduce((a, i) => a + (i.checked ? Number(i.weight) || 0 : 0), 0)
  return { score: total > 0 ? done / total : null, checked: list.filter((i) => i.checked).length, total: list.length }
}

// TARGET se supera con precio >= nivel y STOP_LOSS con precio <= nivel. IN (entrada) solo informa la distancia.
export function evalAlert(a, implied) {
  const level = Number(a.price)
  if (!(level > 0) || implied == null) return { distance: null, reached: null }
  return { distance: level / implied - 1, reached: a.type === 'TARGET' ? implied >= level : a.type === 'STOP_LOSS' ? implied <= level : null }
}

const dateOnly = (s) => (s ? String(s).slice(0, 10) : null)
const ageOf = (s, today) => (s ? Math.max(0, daysBetween(dateOnly(s), today)) : null)

// holdings: filas ya valuadas y consolidadas por activo (positions.js). registered: posiciones registradas (con ratio).
export function buildTracking({ alerts = [], watchlist = [], checklistTickers = [], checklistIndicators = [], registered = [], holdings = [], priceOf = () => null, ccl = null, today }) {
  const held = new Map(holdings.map((h) => [h.ticker, h]))
  const alias = new Map() // subyacente -> ticker del CEDEAR
  const ratio = new Map()
  for (const p of registered) {
    if (p.underlyingTicker && p.underlyingTicker !== p.ticker) alias.set(String(p.underlyingTicker).toUpperCase(), p.ticker)
    if (p.ratio > 0 && !ratio.has(p.ticker)) ratio.set(p.ticker, Number(p.ratio))
  }
  const norm = (s) => String(s || '').toUpperCase().trim()
  const holdingOf = (sym) => held.get(norm(sym)) ?? held.get(alias.get(norm(sym)))
  const cedearOf = (sym) => (held.has(norm(sym)) ? norm(sym) : alias.get(norm(sym)) ?? norm(sym))
  const priceARS = (sym) => priceOf(cedearOf(sym))?.price ?? null
  const impliedOf = (sym) => impliedUnderlying(priceARS(sym), ccl, ratio.get(cedearOf(sym)))

  const alertsBySym = new Map()
  for (const a of alerts) { const s = norm(a.ticker); alertsBySym.set(s, [...(alertsBySym.get(s) || []), a]) }
  const alertText = (sym) => (alertsBySym.get(norm(sym)) || []).map((a) => `${ALERT_LABEL[a.type] ?? a.type} ${a.price}`).join(' · ')

  const alertRows = alerts.map((a) => {
    const h = holdingOf(a.ticker), implied = impliedOf(a.ticker), ev = evalAlert(a, implied)
    return {
      id: a.id, ticker: norm(a.ticker), type: ALERT_LABEL[a.type] ?? a.type, level: Number(a.price) || null,
      status: a.triggered ? 'Disparada' : ev.reached ? 'Superada (sin marcar)' : 'Pendiente',
      implied, distance: ev.distance, reached: ev.reached, triggered: !!a.triggered,
      held: h ? 'Sí' : 'No', qty: h?.qty ?? null, pctUSD: h?.pctUSD ?? null, created: dateOnly(a.created_at ?? a.createdAt), age: ageOf(a.created_at ?? a.createdAt, today),
    }
  })

  const watchRows = watchlist.map((w, i) => {
    const h = holdingOf(w.symbol), p = priceARS(w.symbol)
    return {
      symbol: norm(w.symbol), order: i + 1, created: dateOnly(w.created_at ?? w.createdAt), age: ageOf(w.created_at ?? w.createdAt, today),
      held: h ? 'Sí' : 'No', qty: h?.qty ?? null, pctUSD: h?.pctUSD ?? null, alerts: alertText(w.symbol) || null,
      checklist: null, priceARS: p, priceUSD: p && ccl > 0 ? p / ccl : null, implied: impliedOf(w.symbol),
    }
  })

  const inds = new Map()
  for (const i of checklistIndicators) inds.set(norm(i.ticker), [...(inds.get(norm(i.ticker)) || []), i])
  const watched = new Set(watchlist.map((w) => norm(w.symbol)))
  const checkRows = checklistTickers.map((t) => {
    const s = checklistScore(inds.get(norm(t.symbol)))
    return { symbol: norm(t.symbol), sector: t.sector ?? null, score: s.score, checked: s.checked, total: s.total, held: holdingOf(t.symbol) ? 'Sí' : 'No', watched: watched.has(norm(t.symbol)) ? 'Sí' : 'No', alerts: alertText(t.symbol) || null }
  })
  const scoreOf = new Map(checkRows.map((r) => [r.symbol, r.score]))
  for (const r of watchRows) r.checklist = scoreOf.get(r.symbol) ?? null

  const scores = checkRows.map((r) => r.score).filter((x) => x != null)
  return {
    alertRows, watchRows, checkRows,
    kpis: {
      alerts: alertRows.length, pending: alertRows.filter((a) => !a.triggered && !a.reached).length, triggered: alertRows.filter((a) => a.triggered).length,
      reachedUnmarked: alertRows.filter((a) => a.reached && !a.triggered).length, alertsOnHeld: alertRows.filter((a) => a.held === 'Sí').length,
      watch: watchRows.length, watchHeld: watchRows.filter((w) => w.held === 'Sí').length, check: checkRows.length,
      avgScore: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null, checkHeld: checkRows.filter((c) => c.held === 'Sí').length,
      priced: alertRows.filter((a) => a.implied != null).length,
    },
  }
}
