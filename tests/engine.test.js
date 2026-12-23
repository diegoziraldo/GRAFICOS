import { describe, it, expect } from 'vitest'
import { buildLedger } from '../src/domain/engine.js'
import { computeMetrics, drawdown, cumulative, groupResults } from '../src/domain/metrics.js'
import { resolvePeriod, inRange } from '../src/domain/periods.js'

let id = 0
const T = (o) => ({ id: ++id, assetType: 'CEDEAR', fee: 0, ccl: null, portfolioId: null, ...o })
const buy = (date, ticker, quantity, price, x = {}) => T({ date, ticker, operation: 'COMPRA', quantity, price, ...x })
const sell = (date, ticker, quantity, price, x = {}) => T({ date, ticker, operation: 'VENTA', quantity, price, ...x })

describe('motor contable', () => {
  it('1. operación ganadora', () => {
    const { events } = buildLedger([buy('2025-01-02', 'AAPL', 10, 100), sell('2025-01-10', 'AAPL', 10, 120)])
    expect(events[0].pl).toBeCloseTo(200)
    expect(events[0].plPct).toBeCloseTo(0.2)
    expect(events[0].days).toBe(8)
  })
  it('2. operación perdedora', () => {
    const { events } = buildLedger([buy('2025-01-02', 'AAPL', 10, 100), sell('2025-01-03', 'AAPL', 10, 90)])
    expect(events[0].pl).toBeCloseTo(-100)
  })
  it('3. con comisiones (compra suma al costo, venta resta)', () => {
    const { events } = buildLedger([buy('2025-01-02', 'X', 10, 100, { fee: 10 }), sell('2025-01-03', 'X', 10, 120, { fee: 12 })])
    expect(events[0].costBasis).toBeCloseTo(1010)
    expect(events[0].pl).toBeCloseTo(1200 - 1010 - 12)
  })
  it('4. varias compras y una venta parcial (costo promedio)', () => {
    const { events, open } = buildLedger([
      buy('2025-01-02', 'X', 10, 100), buy('2025-01-05', 'X', 10, 120), sell('2025-01-09', 'X', 5, 130),
    ])
    expect(events[0].pl).toBeCloseTo(5 * (130 - 110))
    expect(open[0].qty).toBe(15)
    expect(open[0].avgCost).toBeCloseTo(110)
  })
  it('5. posición abierta: sin eventos realizados', () => {
    const { events, open } = buildLedger([buy('2025-01-02', 'X', 3, 50)])
    expect(events).toHaveLength(0)
    expect(open[0].invested).toBeCloseTo(150)
  })
  it('6. USD con CCL por operación; sin CCL => null, no inventado', () => {
    const ok = buildLedger([buy('2025-01-02', 'X', 10, 1000, { ccl: 1000 }), sell('2025-01-03', 'X', 10, 1200, { ccl: 1200 })])
    expect(ok.events[0].pl).toBeCloseTo(2000)
    expect(ok.events[0].plUSD).toBeCloseTo(10 * (1 - 1))
    const miss = buildLedger([buy('2025-01-02', 'Y', 10, 1000), sell('2025-01-03', 'Y', 10, 1200, { ccl: 1200 })])
    expect(miss.events[0].plUSD).toBeNull()
    expect(computeMetrics(miss.events, 'USD').excluded).toBe(1)
  })
  it('7. período sin operaciones', () => {
    const m = computeMetrics([], 'ARS')
    expect(m.count).toBe(0); expect(m.winRate).toBeNull(); expect(m.net).toBe(0); expect(m.profitFactor).toBeNull()
  })
  it('8. cartera sin posiciones', () => {
    const { events, open } = buildLedger([])
    expect(events).toEqual([]); expect(open).toEqual([])
  })
  it('9/11. cancelaciones y transferencias no existen en trades: solo COMPRA/VENTA cuentan', () => {
    const { events } = buildLedger([buy('2025-01-02', 'X', 1, 10)])
    expect(events).toHaveLength(0)
  })
  it('10. venta total y recompra: el costo se reinicia', () => {
    const { events, open } = buildLedger([
      buy('2025-01-02', 'X', 10, 100), sell('2025-01-03', 'X', 10, 110), buy('2025-02-01', 'X', 10, 200), sell('2025-02-02', 'X', 5, 210),
    ])
    expect(events[0].pl).toBeCloseTo(100)
    expect(events[1].pl).toBeCloseTo(50)
    expect(open[0].avgCost).toBeCloseTo(200)
  })
  it('separa la misma especie por cartera', () => {
    const { events } = buildLedger([
      buy('2025-01-02', 'X', 10, 100, { portfolioId: 1 }), buy('2025-01-02', 'X', 10, 200, { portfolioId: 2 }),
      sell('2025-01-05', 'X', 10, 150, { portfolioId: 1 }),
    ])
    expect(events[0].pl).toBeCloseTo(500)
  })
  it('venta sin posición se reporta como anomalía', () => {
    const { events, anomalies } = buildLedger([sell('2025-01-02', 'X', 5, 10)])
    expect(events).toHaveLength(0); expect(anomalies).toHaveLength(1)
  })
})

describe('métricas', () => {
  const evs = buildLedger([
    buy('2025-01-02', 'A', 1, 100), sell('2025-01-03', 'A', 1, 150), // +50
    buy('2025-01-04', 'B', 1, 100), sell('2025-01-05', 'B', 1, 70), // -30
    buy('2025-01-06', 'C', 1, 100), sell('2025-01-07', 'C', 1, 60), // -40
    buy('2025-02-01', 'D', 1, 100), sell('2025-02-02', 'D', 1, 200), // +100
  ]).events
  const m = computeMetrics(evs, 'ARS')
  it('win rate, PF, expectativa, rachas', () => {
    expect(m.net).toBeCloseTo(80); expect(m.winRate).toBeCloseTo(0.5)
    expect(m.profitFactor).toBeCloseTo(150 / 70); expect(m.expectancy).toBeCloseTo(20)
    expect(m.maxLossStreak).toBe(2); expect(m.maxWinStreak).toBe(1)
    expect(m.payoff).toBeCloseTo(75 / 35)
  })
  it('drawdown en unidades sobre curva realizada', () => {
    expect(m.maxDrawdown).toBeCloseTo(-70)
    expect(drawdown(cumulative(evs, 'ARS')).durationDays).toBe(4)
  })
  it('agrupación mensual', () => {
    const g = groupResults(evs, 'ARS', 'month')
    expect(g.map((x) => x.key)).toEqual(['2025-01', '2025-02'])
    expect(g[0].value).toBeCloseTo(-20)
  })
})

describe('filtros de fecha', () => {
  it('presets y rangos inclusivos', () => {
    const now = new Date(2025, 5, 15)
    expect(resolvePeriod('prevYear', {}, now)).toEqual({ from: '2024-01-01', to: '2024-12-31' })
    expect(resolvePeriod('prevMonth', {}, now)).toEqual({ from: '2025-05-01', to: '2025-05-31' })
    expect(resolvePeriod('all')).toEqual({ from: null, to: null })
    expect(inRange('2025-05-31', { from: '2025-05-01', to: '2025-05-31' })).toBe(true)
    expect(inRange('2025-06-01', { from: '2025-05-01', to: '2025-05-31' })).toBe(false)
  })
})

import { importFromText, importFiles, parseNumber } from '../src/domain/importer.js'
describe('importación', () => {
  it('CSV con coma decimal y punto y coma, fechas dd/mm/aaaa', () => {
    const csv = 'Fecha;Ticker;Operación;Cantidad;Precio;Comisión;CCL;Cartera\n02/01/2025;aapl;Compra;10;1.234,50;12,5;1100;Principal\n10/01/2025;AAPL;Venta;10;1.300,00;0;1150;Principal'
    const r = importFromText(csv, 'x.csv')
    expect(r.trades).toHaveLength(2)
    expect(r.trades[0]).toMatchObject({ date: '2025-01-02', ticker: 'AAPL', price: 1234.5, fee: 12.5, ccl: 1100 })
    expect(r.portfolios).toEqual([{ id: 1, name: 'Principal' }])
  })
  it('descarta filas inválidas y falla sin columnas obligatorias', () => {
    const r = importFromText('fecha,ticker,operacion,cantidad,precio\n2025-01-02,X,COMPRA,1,10\nmala,X,COMPRA,1,10', 'a.csv')
    expect(r.trades).toHaveLength(1); expect(r.discarded).toBe(1)
    expect(() => importFromText('a,b\n1,2', 'a.csv')).toThrow(/Faltan columnas/)
  })
  it('JSON con el formato de /api/trades', () => {
    const j = JSON.stringify([{ id: 1, date: '2025-01-02', assetType: 'CEDEAR', ticker: 'KO', operation: 'COMPRA', quantity: 2, price: 100, fee: 0, ccl: null, portfolioId: null }])
    expect(importFromText(j, 'a.json').trades).toHaveLength(1)
  })
  it('números', () => { expect(parseNumber('1.234,56')).toBe(1234.56); expect(parseNumber('1,234.56')).toBe(1234.56); expect(parseNumber('')).toBeNull() })
})

describe('importación de backup (portfolio_id + nombres)', () => {
  it('usa portfolio_id y los nombres del archivo de carteras, incluso carteras vacías', () => {
    const trades = 'id,trade_date,asset_type,\'ACCION_AR\')),ticker,operation,quantity,price,fee,ccl,portfolio_id\n"1","2025-01-02","CEDEAR","","AAPL","COMPRA","10","100","0","1000","3"\n"2","2025-01-09","CEDEAR","","AAPL","VENTA","10","120","0","1100","3"'
    const ports = 'id,name,notes\n"1","SILVIO",""\n"3","DIEGO",""'
    const r = importFiles([{ name: 'portfolios.csv', text: ports }, { name: 'trades.csv', text: trades }])
    expect(r.trades).toHaveLength(2)
    expect(r.trades[0].portfolioId).toBe(3)
    expect(r.portfolios).toEqual([{ id: 1, name: 'SILVIO' }, { id: 3, name: 'DIEGO' }])
  })
})

import { replay, tradeTotals, holdStats, daysBetween } from '../src/domain/asset.js'
describe('detalle de activo', () => {
  const ts = [
    buy('2025-01-02', 'Z', 10, 100, { fee: 10 }), buy('2025-01-05', 'Z', 10, 120),
    sell('2025-01-09', 'Z', 5, 130, { fee: 5 }), sell('2025-01-20', 'Z', 15, 140),
  ]
  it('replay coincide con el motor: costo promedio y posición', () => {
    const r = replay(ts)
    expect(r.get(ts[1].id).avgAfter).toBeCloseTo((10 * 100 + 10 + 10 * 120) / 20)
    expect(r.get(ts[2].id).qtyAfter).toBe(15)
    expect(r.get(ts[2].id).avgAfter).toBeCloseTo(r.get(ts[1].id).avgAfter) // vender no cambia el promedio
    expect(r.get(ts[3].id).qtyAfter).toBe(0)
    expect(r.get(ts[3].id).avgAfter).toBeNull()
    const { open } = buildLedger(ts.slice(0, 3))
    expect(open[0].avgCost).toBeCloseTo(r.get(ts[2].id).avgAfter)
  })
  it('totales, comisiones y precios promedio', () => {
    const t = tradeTotals(ts)
    expect(t.buys.qty).toBe(20); expect(t.sells.qty).toBe(20)
    expect(t.buys.avg).toBeCloseTo(110); expect(t.fees).toBe(15)
    expect(t.first).toBe('2025-01-02'); expect(t.last).toBe('2025-01-20')
  })
  it('estadísticas de tenencia y días', () => {
    const h = holdStats(buildLedger(ts).events)
    expect(h).toMatchObject({ min: 7, max: 18 }); expect(h.avg).toBeCloseTo(12.5)
    expect(holdStats([])).toBeNull()
    expect(daysBetween('2025-01-01', '2025-01-31')).toBe(30)
  })
})

import { normalizeCaucion, caucionMetrics, groupCauciones, cumulativeRealized, addDays, isOverdue } from '../src/domain/cauciones.js'
describe('cauciones', () => {
  const base = { id: 1, startDate: '2026-09-29', termDays: 1, amount: 172594, currency: 'ARS', tna: 21.1, broker: 'IOL', feeType: 'FIXED', feeValue: 11.34, status: 'FINALIZADA' }
  it('comisión fija (fila real del backup): bruto, neto y TNA neta', () => {
    const c = normalizeCaucion(base)
    expect(c.grossInterest).toBeCloseTo(99.77, 2); expect(c.brokerFee).toBe(11.34)
    expect(c.netGain).toBeCloseTo(88.43, 2); expect(c.netTNA).toBeCloseTo(18.7, 1)
    expect(c.endDate).toBe('2026-09-30'); expect(c.totalToReceive).toBeCloseTo(172594 + 88.43, 2)
  })
  it('comisión porcentual sobre el interés bruto', () => {
    const c = normalizeCaucion({ ...base, amount: 100000, tna: 36.5, termDays: 10, feeType: 'PERCENT', feeValue: 10 })
    expect(c.grossInterest).toBe(1000); expect(c.brokerFee).toBe(100); expect(c.netGain).toBe(900); expect(c.netTNA).toBeCloseTo(32.85, 2)
  })
  it('acepta snake_case de un CSV y descarta filas inválidas', () => {
    const c = normalizeCaucion({ id: '2', start_date: '2026-09-30', term_days: '1', amount: '172683', currency: 'ARS', tna: '25.1', fee_type: 'FIXED', fee_value: '11.35', status: 'FINALIZADA' })
    expect(c.netGain).toBeCloseTo(172683 * 0.251 / 365 - 11.35, 1)
    expect(normalizeCaucion({ ...base, amount: 0 })).toBeNull(); expect(normalizeCaucion({ ...base, feeType: 'X' })).toBeNull()
    expect(normalizeCaucion({ ...base, startDate: 'ayer' })).toBeNull()
  })
  it('fechas: vencimiento en UTC y caución vencida sin finalizar', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(isOverdue(normalizeCaucion({ ...base, status: 'ACTIVA' }), '2026-10-05')).toBe(true)
    expect(isOverdue(normalizeCaucion({ ...base, status: 'FINALIZADA' }), '2026-10-05')).toBe(false)
  })
  it('métricas: cobrada vs proyectada, capital activo y TNA neta ponderada por capital-días', () => {
    const a = normalizeCaucion({ ...base, id: 1, amount: 100000, tna: 36.5, termDays: 10, feeType: 'PERCENT', feeValue: 10 }) // neto 900
    const b = normalizeCaucion({ ...base, id: 2, amount: 200000, tna: 36.5, termDays: 5, feeType: 'PERCENT', feeValue: 0, status: 'ACTIVA', startDate: '2026-11-10' }) // neto 1000
    const m = caucionMetrics([a, b], '2026-11-12')
    expect(m.realized).toBe(900); expect(m.projected).toBe(1000); expect(m.net).toBe(1900); expect(m.capitalActive).toBe(200000)
    expect(m.tnaNet).toBeCloseTo((1900 / (100000 * 10 + 200000 * 5)) * 365 * 100, 6)
    expect(m.next.id).toBe(2); expect(m.overdueCount).toBe(0); expect(m.feeShare).toBeCloseTo(100 / 2000, 6)
    expect(caucionMetrics([], '2026-11-12')).toMatchObject({ count: 0, net: 0, tnaNet: null, next: null })
  })
  it('agrupación por vencimiento y acumulado cobrado', () => {
    const l = [
      normalizeCaucion({ ...base, id: 1, startDate: '2026-09-29' }), normalizeCaucion({ ...base, id: 2, startDate: '2026-10-05' }),
      normalizeCaucion({ ...base, id: 3, startDate: '2026-10-06', status: 'ACTIVA' }),
    ]
    const g = groupCauciones(l, 'month')
    expect(g.map((x) => x.key)).toEqual(['2026-09', '2026-10'])
    expect(g[1].realized).toBeCloseTo(88.43, 2); expect(g[1].projected).toBeCloseTo(88.43, 2)
    const c = cumulativeRealized(l); expect(c).toHaveLength(2); expect(c[1].value).toBeCloseTo(176.86, 2)
  })
  it('importa el export de la base (cabeceras partidas por CHECK) junto a las operaciones', () => {
    const cau = "id,start_date,term_days,amount,currency,'USD')),tna,broker,fee_type,'FIXED')),fee_value,status,'FINALIZADA')),notes,created_at,updated_at\n\"1\",\"2026-09-29\",\"1\",\"172594\",\"ARS\",\"\",\"21.1\",\"IOL\",\"FIXED\",\"\",\"11.34\",\"FINALIZADA\",\"\",\"IOL\",\"2026-09-29 20:01:22\",\"2026-09-30 17:40:13\""
    const trades = 'fecha,ticker,operacion,cantidad,precio\n2026-01-02,X,COMPRA,1,10'
    const r = importFiles([{ name: 'cauciones.csv', text: cau }, { name: 'trades.csv', text: trades }])
    expect(r.trades).toHaveLength(1); expect(r.cauciones).toHaveLength(1)
    expect(r.cauciones[0]).toMatchObject({ broker: 'IOL', status: 'FINALIZADA', netGain: 88.43 })
    const only = importFiles([{ name: 'c.csv', text: cau }]); expect(only.trades).toEqual([]); expect(only.cauciones).toHaveLength(1)
  })
})

import { valueRow, valuePositions, positionTotals, consolidateByTicker } from '../src/domain/positions.js'
import { parsePanel, parseDolarApi, parseData912Ccl, validCcl } from '../src/api/quotes.js'
describe('posiciones abiertas en USD', () => {
  // 10 u. a $100 con $10 de comisión, CCL de compra 1000  =>  invertido $1.010 = US$1,01
  const open = buildLedger([buy('2025-01-02', 'PX', 10, 100, { fee: 10, ccl: 1000 })]).open[0]
  it('costo en USD con el CCL de cada compra; valor y rendimiento con precio y CCL de hoy', () => {
    expect(open.invested).toBeCloseTo(1010); expect(open.investedUSD).toBeCloseTo(1.01)
    const r = valueRow(open, 150, 1200, '2025-02-01')
    expect(r.valueARS).toBe(1500); expect(r.valueUSD).toBeCloseTo(1.25)
    expect(r.pnlUSD).toBeCloseTo(0.24); expect(r.pctUSD).toBeCloseTo(0.24 / 1.01, 6)
    expect(r.pnlARS).toBeCloseTo(490); expect(r.pctARS).toBeCloseTo(490 / 1010, 6)
    expect(r.cclBuy).toBeCloseTo(1000); expect(r.daysOpen).toBe(30)
  })
  it('el dólar sube: rinde más en pesos que en dólares (mismo precio en USD, sin ganancia real)', () => {
    const r = valueRow({ ...open, invested: 1000, investedUSD: 1 }, 120, 1200, '2025-02-01') // precio en ARS y CCL +20%
    expect(r.pctARS).toBeCloseTo(0.2); expect(r.pctUSD).toBeCloseTo(0, 6)
  })
  it('sin precio, sin CCL de hoy o sin CCL de compra: queda null, no se estima', () => {
    expect(valueRow(open, null, 1200, '2025-02-01')).toMatchObject({ valueARS: null, valueUSD: null, pnlUSD: null, pctUSD: null, hasUSD: false })
    const noCcl = valueRow(open, 150, null, '2025-02-01'); expect(noCcl.pctARS).toBeCloseTo(0.485, 2); expect(noCcl.pnlUSD).toBeNull()
    const noBuy = valueRow({ ...open, investedUSD: null }, 150, 1200, '2025-02-01'); expect(noBuy.pctARS).not.toBeNull(); expect(noBuy.pctUSD).toBeNull(); expect(noBuy.cclBuy).toBeNull()
  })
  it('consolida por activo entre carteras (y propaga la falta de CCL)', () => {
    const ts = [buy('2025-01-02', 'Q', 10, 100, { ccl: 1000, portfolioId: 1 }), buy('2025-01-09', 'Q', 10, 120, { ccl: 1100, portfolioId: 2 })]
    const [c] = consolidateByTicker(buildLedger(ts).open)
    expect(c.qty).toBe(20); expect(c.invested).toBeCloseTo(2200); expect(c.investedUSD).toBeCloseTo(1 + 120 * 10 / 1100, 6)
    expect(c.avgCost).toBeCloseTo(110); expect(c.portfolioIds).toEqual([1, 2]); expect(c.openDate).toBe('2025-01-02')
    const [n] = consolidateByTicker(buildLedger([...ts.slice(0, 1), buy('2025-01-09', 'Q', 1, 120, { portfolioId: 2 })]).open)
    expect(n.investedUSD).toBeNull()
  })
  it('totales USD solo con posiciones completas; pesos con todas las que tienen precio', () => {
    const o = buildLedger([buy('2025-01-02', 'A', 10, 100, { ccl: 1000 }), buy('2025-01-02', 'B', 10, 200, { ccl: 1000 }), buy('2025-01-02', 'C', 10, 50)]).open
    const prices = { A: { price: 120 }, B: { price: 150 }, C: { price: 60 } }
    const rows = valuePositions(o, (t) => prices[t], 1000, '2025-01-12')
    const t = positionTotals(rows, 1000)
    expect(t.usdOk).toBe(2); expect(t.noBuyCcl).toEqual(['C']); expect(t.priced).toBe(3)
    expect(t.investedUSD).toBeCloseTo(3); expect(t.valueUSD).toBeCloseTo(2.7); expect(t.pnlUSD).toBeCloseTo(-0.3); expect(t.pctUSD).toBeCloseTo(-0.1, 6)
    expect(t.best.ticker).toBe('A'); expect(t.worst.ticker).toBe('B')
    expect(rows.find((r) => r.ticker === 'C').weight).toBeCloseTo(0.6 / 3.3, 6) // tiene valor actual aunque no costo en USD
    expect(rows.filter((r) => r.weight != null).reduce((a, r) => a + r.weight, 0)).toBeCloseTo(1)
    expect(positionTotals([], 1000)).toMatchObject({ count: 0, usdOk: 0, pctUSD: null, best: null })
  })
})
describe('lectores de cotizaciones (formas supuestas, con validación)', () => {
  it('panel de precios: tolera nombres de campo y descarta valores inválidos', () => {
    const m = parsePanel([{ symbol: 'aapl', c: 21500.5 }, { ticker: 'KO', last: '18.250,0' }, { symbol: 'X', c: 0 }, { symbol: 'Y', c: 'abc' }, {}, null])
    expect(m.get('AAPL')).toBe(21500.5); expect(m.has('X')).toBe(false); expect(m.has('Y')).toBe(false)
    expect(parsePanel({ data: [{ symbol: 'Z', price: 5 }] }).get('Z')).toBe(5); expect(parsePanel('error').size).toBe(0); expect(parsePanel(null).size).toBe(0)
  })
  it('CCL: toma la venta de DolarAPI y rechaza valores absurdos', () => {
    expect(parseDolarApi({ compra: 1480, venta: 1490, fechaActualizacion: '2026-11-13T15:00:00Z' })).toEqual({ value: 1490, ts: '2026-11-13T15:00:00Z' })
    expect(parseDolarApi({ compra: 1480 }).value).toBe(1480)
    expect(parseDolarApi({ venta: 5 })).toBeNull(); expect(parseDolarApi({})).toBeNull(); expect(parseDolarApi(null)).toBeNull()
    expect(parseData912Ccl([{ mark: 1495.2 }]).value).toBe(1495.2); expect(parseData912Ccl([])).toBeNull()
    expect(validCcl(99)).toBeNull(); expect(validCcl(1500)).toBe(1500)
  })
})

import { parseQuery, matchesQuery } from '../src/domain/positions.js'
describe('búsqueda de posiciones', () => {
  it('uno o varios activos, sin importar mayúsculas ni separadores', () => {
    expect(parseQuery(' aapl, nvda;  meli ')).toEqual(['AAPL', 'NVDA', 'MELI']); expect(parseQuery('')).toEqual([]); expect(parseQuery(null)).toEqual([])
    expect(matchesQuery('AAPL', parseQuery('aap'))).toBe(true); expect(matchesQuery('AAPL', parseQuery('nvda, aapl'))).toBe(true)
    expect(matchesQuery('KO', parseQuery('aapl'))).toBe(false); expect(matchesQuery('KO', [])).toBe(true)
  })
})

import { runChecks } from '../src/domain/quality.js'
import { toCsv } from '../src/domain/csv.js'
import { kindOf, parseTable } from '../src/domain/importer.js'
describe('calidad de datos', () => {
  const lvl = (checks, id) => checks.find((c) => c.id === id)
  const run = (trades, extra = {}) => runChecks({ trades, ledger: buildLedger(trades), today: '2026-01-10', ...extra })
  it('todo en orden: sin avisos', () => {
    const c = run([buy('2025-01-02', 'A', 10, 100, { ccl: 1000, fee: 1, portfolioId: 1 }), sell('2025-01-09', 'A', 5, 110, { ccl: 1100, fee: 1, portfolioId: 1 })])
    expect(c.filter((x) => x.level === 'warn')).toHaveLength(0)
    expect(lvl(c, 'ccl').level).toBe('ok'); expect(lvl(c, 'dup').level).toBe('ok'); expect(lvl(c, 'fee').level).toBe('ok')
  })
  it('sin CCL, sin cartera, sin comisión, repetidas y fecha futura', () => {
    const t = [buy('2025-01-02', 'A', 10, 100), buy('2025-01-02', 'A', 10, 100), buy('2026-03-01', 'B', 1, 5, { ccl: 900, fee: 1, portfolioId: 1 })]
    const c = run(t)
    expect(lvl(c, 'ccl')).toMatchObject({ level: 'warn' }); expect(lvl(c, 'ccl').items).toHaveLength(2)
    expect(lvl(c, 'dup').level).toBe('warn'); expect(lvl(c, 'dup').items[0]).toMatch(/× 2/)
    expect(lvl(c, 'future').level).toBe('warn'); expect(lvl(c, 'pf').level).toBe('info'); expect(lvl(c, 'fee').level).toBe('info')
    expect(c[0].level).toBe('warn') // los avisos van primero
  })
  it('venta mayor a lo comprado', () => {
    expect(lvl(run([buy('2025-01-02', 'A', 1, 10, { ccl: 1 }), sell('2025-01-05', 'A', 3, 12, { ccl: 1 })]), 'anom').level).toBe('warn')
  })
  it('tipo de instrumento distinto entre operaciones y posiciones registradas', () => {
    const t = [buy('2025-01-02', 'TGS', 10, 100, { ccl: 1, portfolioId: 3, assetType: 'CEDEAR' })]
    const pos = [{ portfolioId: 3, ticker: 'TGS', assetType: 'ACCION_AR', quantity: 10, avgPrice: 100 }]
    const c = run(t, { positions: pos }); expect(lvl(c, 'type').level).toBe('warn'); expect(lvl(c, 'type').items[0]).toMatch(/TGS.*CEDEAR.*ACCION_AR/)
    expect(lvl(run(t, { positions: [{ ...pos[0], assetType: 'CEDEAR' }] }), 'type').level).toBe('ok')
  })
  it('posiciones registradas vs. operaciones: coinciden, difieren, faltan', () => {
    const t = [buy('2025-01-02', 'A', 10, 100, { ccl: 1, portfolioId: 1 }), buy('2025-01-02', 'B', 5, 50, { ccl: 1, portfolioId: 1 })]
    const ok = [{ portfolioId: 1, ticker: 'A', quantity: 10, avgPrice: 100, assetType: 'CEDEAR' }, { portfolioId: 1, ticker: 'B', quantity: 5, avgPrice: 50, assetType: 'CEDEAR' }]
    expect(lvl(run(t, { positions: ok }), 'recon')).toMatchObject({ level: 'ok' })
    const bad = lvl(run(t, { positions: [{ ...ok[0], quantity: 12 }, { portfolioId: 2, ticker: 'Z', quantity: 1, avgPrice: 1, assetType: 'CEDEAR' }] }), 'recon')
    expect(bad.level).toBe('warn'); expect(bad.items).toHaveLength(3) // A distinta, B no registrada, Z solo registrada
    expect(lvl(run(t, { positions: [] }), 'recon').level).toBe('info'); expect(lvl(run(t), 'recon').level).toBe('info')
  })
  it('precio fuera de lo habitual (posible error de tipeo) y cauciones vencidas', () => {
    const t = [buy('2025-01-02', 'L', 1, 100, { ccl: 1 }), buy('2025-01-03', 'L', 1, 105, { ccl: 1 }), buy('2025-01-04', 'L', 1, 98, { ccl: 1 }), buy('2025-01-05', 'L', 1, 1000, { ccl: 1 })]
    const o = lvl(run(t), 'outl'); expect(o.level).toBe('info'); expect(o.items).toHaveLength(1); expect(o.items[0]).toMatch(/precio 1000/)
    const cau = [{ status: 'ACTIVA', endDate: '2025-12-01', startDate: '2025-11-30', broker: 'IOL', currency: 'ARS', amount: 1000 }, { status: 'FINALIZADA', endDate: '2025-01-01', startDate: '2024-12-31', broker: 'IOL', currency: 'ARS', amount: 1 }]
    expect(lvl(run(t, { cauciones: cau }), 'cau')).toMatchObject({ level: 'warn' }); expect(lvl(run(t, { cauciones: [cau[1]] }), 'cau').level).toBe('ok')
  })
  it('limita el detalle a 25 y cuenta el resto', () => {
    const t = Array.from({ length: 40 }, (_, i) => buy(`2025-01-${String((i % 28) + 1).padStart(2, '0')}`, `T${i}`, 1, 10))
    const c = lvl(run(t), 'ccl'); expect(c.items).toHaveLength(25); expect(c.more).toBe(15)
  })
})
describe('lectura de las otras tablas del backup y CSV', () => {
  it('reconoce cada tabla por su cabecera (incluidas las partidas por CHECK)', () => {
    expect(kindOf("id,ticker,type,'TARGET','STOP_LOSS')),price,triggered,created_at,updated_at\n\"5\",\"AAPL\",\"TARGET\",\"\",\"\",\"419.46\",\"0\",\"2026-09-12\",\"2026-09-14\"")).toBe('alerts')
    expect(kindOf('id,symbol,name,position,created_at\n"53","AMAT","P","0","2026-09-14"')).toBe('watchlist')
    expect(kindOf('id,symbol,sector,expanded,created_at,updated_at\n"6","AAPL","Tec","0","a","b"')).toBe('checklistTickers')
    expect(kindOf('id,ticker_id,text,weight,checked,position,created_at\n"17","7","x","3","1","0","a"')).toBe('checklistIndicators')
    expect(kindOf("id,portfolio_id,asset_type,'ACCION_AR')),ticker,underlying_ticker,ratio,sector,quantity,avg_price,target_weight,manual_price,created_at,updated_at\n\"1\"")).toBe('positions')
    expect(kindOf('fecha,ticker,operacion,cantidad,precio\n2025-01-02,X,COMPRA,1,10')).toBe('trades')
  })
  it('parseTable: camelCase, números y vacíos como null, ignora cabeceras inválidas', () => {
    const r = parseTable("id,portfolio_id,asset_type,'ACCION_AR')),ticker,ratio,avg_price,manual_price\n\"100\",\"3\",\"CEDEAR\",\"\",\"GLOB\",\"\",\"10941.13\",\"\"")
    expect(r).toEqual([{ id: 100, portfolioId: 3, assetType: 'CEDEAR', ticker: 'GLOB', ratio: null, avgPrice: 10941.13, manualPrice: null }])
  })
  it('importFiles: checklist enlaza indicadores con su ticker, y acepta archivos sueltos', () => {
    const r = importFiles([
      { name: 't.csv', text: 'id,symbol,sector,expanded,created_at,updated_at\n"6","AAPL","Tec","0","a","b"' },
      { name: 'i.csv', text: 'id,ticker_id,text,weight,checked,position,created_at\n"17","6","Tendencia","3","1","0","a"' },
    ])
    expect(r.trades).toEqual([]); expect(r.extras.checklistIndicators[0]).toMatchObject({ ticker: 'AAPL', text: 'Tendencia', checked: 1 })
    expect(() => importFiles([{ name: 'x.csv', text: '' }])).toThrow()
  })
  it('toCsv escapa comas, comillas y saltos de línea', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'di "hola"'], [null, 'l1\nl2']])).toBe('a,b\r\n"x,y","di ""hola"""\r\n,"l1\nl2"')
  })
})

describe('carteras vs. watchlist (ambas tienen columna name)', () => {
  it('importar juntos portfolios y watchlist no los confunde', () => {
    const r = importFiles([
      { name: 'watchlist_us.csv', text: 'id,symbol,name,position,created_at\n"53","AMAT","Applied Materials","0","2026-09-14"' },
      { name: 'portfolios.csv', text: 'id,name,notes,created_at,updated_at\n"3","DIEGO","","a","b"' },
      { name: 'trades.csv', text: 'fecha,ticker,operacion,cantidad,precio,portfolio_id\n2026-01-02,X,COMPRA,1,10,3' },
    ])
    expect(r.portfolios).toEqual([{ id: 3, name: 'DIEGO' }]); expect(r.extras.watchlist).toHaveLength(1); expect(r.trades).toHaveLength(1)
  })
})

import { capitalPoints, capitalStats, flowsByPeriod } from '../src/domain/capital.js'
import { impliedUnderlying, checklistScore, evalAlert, buildTracking } from '../src/domain/tracking.js'
describe('evolución del capital (a costo)', () => {
  const ts = [
    buy('2025-01-02', 'A', 10, 100, { fee: 10, ccl: 1000, portfolioId: 1 }),   // costo 1010 ARS · US$1,01
    buy('2025-01-10', 'B', 5, 200, { ccl: 1000, portfolioId: 2 }),             // +1000 ARS · +US$1
    sell('2025-01-20', 'A', 10, 120, { ccl: 1100, portfolioId: 1 }),           // cierra A
  ]
  const tl = buildLedger(ts).timeline
  it('el motor deja una foto por día con el costo de cada posición abierta', () => {
    expect(tl.map((s) => s.date)).toEqual(['2025-01-02', '2025-01-10', '2025-01-20'])
    expect(tl[1].positions.reduce((a, e) => a + e[3], 0)).toBeCloseTo(2010); expect(tl[2].positions).toHaveLength(1)
  })
  it('serie escalonada, extendida hasta hoy, con máximo, promedio por días y variación', () => {
    const pts = capitalPoints(tl, { today: '2025-01-30' })
    expect(pts.map((p) => [p.date, p.ars])).toEqual([['2025-01-02', 1010], ['2025-01-10', 2010], ['2025-01-20', 1000], ['2025-01-30', 1000]])
    const s = capitalStats(pts, 'ARS')
    expect(s).toMatchObject({ start: 1010, end: 1000, peak: 2010, peakDate: '2025-01-10', change: -10 })
    expect(s.avg).toBeCloseTo((1010 * 8 + 2010 * 10 + 1000 * 10) / 28, 6); expect(s.changePct).toBeCloseTo(-10 / 1010, 6)
    expect(capitalStats(pts, 'USD')).toMatchObject({ start: expect.closeTo(1.01, 6), peak: expect.closeTo(2.01, 6) })
  })
  it('ventana de período: arranca con el estado vigente a esa fecha; antes de la primera operación no hay serie', () => {
    const w = capitalPoints(tl, { from: '2025-01-15', to: '2025-01-25', today: '2025-01-30' })
    expect(w.map((p) => [p.date, p.ars])).toEqual([['2025-01-15', 2010], ['2025-01-20', 1000], ['2025-01-25', 1000]])
    expect(capitalPoints(tl, { from: '2024-01-01', to: '2024-12-31', today: '2025-01-30' })).toEqual([])
    expect(capitalPoints([], { today: '2025-01-30' })).toEqual([])
  })
  it('filtros y agrupación por cartera', () => {
    const p1 = capitalPoints(tl, { passes: (e) => e[0] === 1, today: '2025-01-30' })
    expect(p1.map((p) => p.ars)).toEqual([1010, 1010, 0, 0])
    const g = capitalPoints(tl, { keyFn: (e) => `C${e[0]}`, today: '2025-01-30' })[1].groups
    expect(g.get('C1').ars).toBeCloseTo(1010); expect(g.get('C2').ars).toBeCloseTo(1000)
  })
  it('varias operaciones el mismo día: queda el estado de fin de día; sin CCL el USD queda incompleto y se avisa', () => {
    const two = buildLedger([buy('2025-02-01', 'A', 1, 100, { ccl: 1000 }), buy('2025-02-01', 'B', 1, 50), sell('2025-02-01', 'A', 1, 110, { ccl: 1000 })]).timeline
    expect(two).toHaveLength(1)
    const pts = capitalPoints(two, { today: '2025-02-01' }); expect(pts[0]).toMatchObject({ ars: 50, usd: 0, missing: 1 })
    expect(capitalStats(pts, 'USD').usdMissing).toBe(1)
  })
  it('compras y ventas por período (brutas); en USD solo con CCL', () => {
    const f = flowsByPeriod(ts, 'ARS', 'month')
    expect(f.rows).toEqual([{ key: '2025-01', buys: 2000, sells: 1200 }]); expect(f.buys - f.sells).toBe(800)
    const noCcl = flowsByPeriod([...ts, buy('2025-01-25', 'C', 1, 10)], 'USD', 'month')
    expect(noCcl.skipped).toBe(1); expect(noCcl.rows[0].buys).toBeCloseTo(2); expect(noCcl.rows[0].sells).toBeCloseTo(1200 / 1100, 6)
  })
})
describe('seguimiento: alertas, watchlist y checklist', () => {
  it('precio estimado del subyacente y puntaje del checklist', () => {
    expect(impliedUnderlying(30000, 1500, 20)).toBe(400); expect(impliedUnderlying(30000, 1500, null)).toBeNull(); expect(impliedUnderlying(0, 1500, 20)).toBeNull()
    expect(checklistScore([{ weight: 3, checked: true }, { weight: 1, checked: false }, { weight: 1, checked: true }])).toEqual({ score: 4 / 5, checked: 2, total: 3 })
    expect(checklistScore([]).score).toBeNull(); expect(checklistScore(undefined).total).toBe(0)
  })
  it('objetivo y stop se superan según el precio; entrada solo informa la distancia', () => {
    expect(evalAlert({ type: 'TARGET', price: 419.46 }, 400).reached).toBe(false); expect(evalAlert({ type: 'TARGET', price: 419.46 }, 400).distance).toBeCloseTo(419.46 / 400 - 1, 6)
    expect(evalAlert({ type: 'TARGET', price: 400 }, 400).reached).toBe(true); expect(evalAlert({ type: 'STOP_LOSS', price: 309 }, 300).reached).toBe(true)
    expect(evalAlert({ type: 'STOP_LOSS', price: 309 }, 310).reached).toBe(false)
    expect(evalAlert({ type: 'IN', price: 365 }, 400)).toEqual({ distance: 365 / 400 - 1, reached: null })
    expect(evalAlert({ type: 'IN', price: 365 }, null)).toEqual({ distance: null, reached: null }); expect(evalAlert({ type: 'IN', price: null }, 400).distance).toBeNull()
  })
  const holdings = [{ ticker: 'AAPL', qty: 10, pctUSD: 0.12 }]
  const registered = [{ ticker: 'AAPL', underlyingTicker: 'AAPL', ratio: 20 }, { ticker: 'MELI', underlyingTicker: 'MELI', ratio: 120 }]
  const base = { holdings, registered, ccl: 1500, today: '2026-10-10',
    alerts: [{ id: 1, ticker: 'aapl', type: 'TARGET', price: 419.46, triggered: false, created_at: '2026-09-12 01:13:51' }, { id: 2, ticker: 'AAPL', type: 'STOP_LOSS', price: 309.43, triggered: true, created_at: '2026-09-14' }, { id: 3, ticker: 'SNDK', type: 'IN', price: 2000, triggered: false }],
    watchlist: [{ symbol: 'AAPL', created_at: '2026-09-14 21:08:41' }, { symbol: 'AMAT', created_at: '2026-10-01' }],
    checklistTickers: [{ symbol: 'AAPL', sector: 'Tec' }, { symbol: 'AMAT', sector: 'Semis' }], checklistIndicators: [{ ticker: 'AAPL', weight: 3, checked: 1 }, { ticker: 'AAPL', weight: 1, checked: 0 }] }
  it('cruza alertas con la cartera y estima el precio con el ratio', () => {
    const t = buildTracking({ ...base, priceOf: (tk) => (tk === 'AAPL' ? { price: 30000 } : null) })
    const [target, stop, entry] = t.alertRows
    expect(target).toMatchObject({ ticker: 'AAPL', type: 'Objetivo', status: 'Pendiente', held: 'Sí', qty: 10, pctUSD: 0.12, age: 28 }); expect(target.implied).toBe(400); expect(target.distance).toBeCloseTo(0.04865, 4)
    expect(stop.status).toBe('Disparada'); expect(entry).toMatchObject({ held: 'No', implied: null, distance: null, status: 'Pendiente' })
    const high = buildTracking({ ...base, priceOf: () => ({ price: 40000 }) }).alertRows[0]
    expect(high.status).toBe('Superada (sin marcar)'); expect(high.reached).toBe(true)
  })
  it('sin precio no se estima nada; la watchlist y el checklist se cruzan por símbolo', () => {
    const t = buildTracking({ ...base, priceOf: () => null })
    expect(t.alertRows.every((a) => a.implied == null && a.distance == null)).toBe(true)
    expect(t.watchRows.map((w) => [w.symbol, w.held, w.alerts, w.checklist])).toEqual([['AAPL', 'Sí', 'Objetivo 419.46 · Stop loss 309.43', 0.75], ['AMAT', 'No', null, null]])
    expect(t.checkRows.find((c) => c.symbol === 'AAPL')).toMatchObject({ score: 0.75, checked: 1, total: 2, held: 'Sí', watched: 'Sí' })
    expect(t.kpis).toMatchObject({ alerts: 3, pending: 2, triggered: 1, alertsOnHeld: 2, watch: 2, watchHeld: 1, check: 2, avgScore: 0.75 })
  })
  it('reconoce el CEDEAR por el ticker del subyacente', () => {
    const r = buildTracking({ holdings: [{ ticker: 'BRKB', qty: 1, pctUSD: 0 }], registered: [{ ticker: 'BRKB', underlyingTicker: 'BRK.B', ratio: 22 }], watchlist: [{ symbol: 'BRK.B' }], priceOf: (t) => (t === 'BRKB' ? { price: 22000 } : null), ccl: 1000, today: '2026-01-01' })
    expect(r.watchRows[0]).toMatchObject({ held: 'Sí', priceARS: 22000 }); expect(r.watchRows[0].implied).toBe(484)
  })
})

import { dualTotals } from '../src/domain/positions.js'
describe('resumen en pesos y en dólares', () => {
  const o = buildLedger([
    buy('2025-01-02', 'A', 10, 100, { ccl: 1000 }),                 // 1000 ARS · US$1,00
    buy('2025-01-02', 'B', 10, 200, { ccl: 1250 }),                 // 2000 ARS · US$1,60
    buy('2025-01-02', 'C', 10, 50),                                 // 500 ARS · sin CCL de compra
    buy('2025-01-02', 'D', 10, 300, { ccl: 1000 }),                 // 3000 ARS · US$3,00 (sin precio hoy)
  ]).open
  const prices = { A: { price: 120 }, B: { price: 210 }, C: { price: 70 } }
  const rows = valuePositions(o, (t) => prices[t], 1500, '2025-01-12')
  const D = dualTotals(rows, 1500)
  it('invertido cuenta TODAS las posiciones (aunque no tengan precio) y en USD las que tienen CCL', () => {
    expect(D.invested.ars).toBeCloseTo(6500); expect(D.invested.usd).toBeCloseTo(5.6); expect(D.invested.usdCount).toBe(3); expect(D.invested.usdComplete).toBe(false)
    expect(D.noPrice).toEqual(['D']); expect(D.noBuyCcl).toEqual(['C'])
  })
  it('valor, resultado y rendimiento: pesos y dólares sobre el MISMO conjunto (con precio, CCL de hoy y de compra)', () => {
    const v = D.valued
    expect(v.count).toBe(2); expect(v.investedARS).toBeCloseTo(3000); expect(v.investedUSD).toBeCloseTo(2.6)
    expect(v.valueARS).toBeCloseTo(3300); expect(v.valueUSD).toBeCloseTo(2.2)
    expect(v.pnlARS).toBeCloseTo(300); expect(v.pctARS).toBeCloseTo(0.1, 6); expect(v.pnlUSD).toBeCloseTo(-0.4); expect(v.pctUSD).toBeCloseTo(-0.4 / 2.6, 6)
    expect(v.share).toBeCloseTo(3000 / 6500, 6)
  })
  it('relación exacta entre ambos rendimientos y el movimiento del dólar', () => {
    const { valued: v, fx } = D
    expect(fx.cclBuy).toBeCloseTo(3000 / 2.6, 6); expect(fx.move).toBeCloseTo(1500 / (3000 / 2.6) - 1, 6)
    expect(1 + v.pctUSD).toBeCloseTo((1 + v.pctARS) * (fx.cclBuy / 1500), 9)
  })
  it('mejor y peor posición en cada moneda; sin CCL de hoy no hay dólares pero sí pesos; sin posiciones todo vacío', () => {
    // en pesos A rinde +20% y B +5%; en dólares A -20% y B -12,5% (compraron con distinto CCL): el orden se invierte
    expect(D.usd.best.ticker).toBe('B'); expect(D.usd.worst.ticker).toBe('A'); expect(D.ars.best.ticker).toBe('C'); expect(D.ars.worst.ticker).toBe('B')
    const noCcl = dualTotals(valuePositions(o, (t) => prices[t], null, '2025-01-12'), null)
    expect(noCcl.valued.count).toBe(0); expect(noCcl.valued.pctUSD).toBeNull(); expect(noCcl.fx.move).toBeNull(); expect(noCcl.invested.ars).toBeCloseTo(6500)
    expect(dualTotals([], 1500)).toMatchObject({ count: 0, valued: { count: 0, pctARS: null, share: null }, invested: { ars: 0, usd: 0 } })
  })
})
