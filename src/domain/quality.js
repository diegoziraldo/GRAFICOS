// Chequeos de calidad de datos (solo lectura): no corrigen nada, señalan qué revisar.
// Cada chequeo: { id, level: 'warn' | 'info' | 'ok', title, detail, items[], more }
const fmtD = (d) => String(d).split('-').reverse().join('/')
const lbl = (t) => `${fmtD(t.date)} · ${t.ticker} · ${t.operation === 'COMPRA' ? 'compra' : 'venta'}`
const cut = (arr, n = 25) => ({ items: arr.slice(0, n), more: Math.max(0, arr.length - n) })
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const check = (id, level, title, detail, list = []) => ({ id, level, title, detail, ...cut(list) })

export function runChecks({ trades = [], cauciones = [], positions = null, ledger = { open: [], anomalies: [] }, portfolioName = (id) => `Cartera ${id}`, today }) {
  const out = []
  const n = trades.length

  const noCcl = trades.filter((t) => !t.ccl)
  out.push(noCcl.length
    ? check('ccl', 'warn', 'Operaciones sin CCL', `${noCcl.length} de ${n} operaciones no tienen CCL cargado: su costo y resultado en USD no se pueden calcular.`, noCcl.map(lbl))
    : check('ccl', 'ok', 'CCL en todas las operaciones', `Las ${n} operaciones tienen CCL cargado.`))

  const noPf = trades.filter((t) => t.portfolioId == null)
  out.push(noPf.length
    ? check('pf', 'info', 'Operaciones sin cartera', `${noPf.length} operaciones no están asignadas a ninguna cartera: el filtro por cartera no las incluye.`, noPf.map(lbl))
    : check('pf', 'ok', 'Todas las operaciones tienen cartera', 'Ninguna operación queda sin asignar.'))

  out.push(ledger.anomalies.length
    ? check('anom', 'warn', 'Ventas sin posición suficiente', `${ledger.anomalies.length} venta(s) superan lo comprado hasta esa fecha (se recortaron o ignoraron en los cálculos). Suele indicar una compra sin cargar o una fecha mal puesta.`, ledger.anomalies.map((a) => `Operación #${a.tradeId} · ${a.ticker}: ${a.reason}`))
    : check('anom', 'ok', 'Ventas con posición suficiente', 'Ninguna venta supera lo que había comprado.'))

  const groups = new Map()
  for (const t of trades) { const k = [t.date, t.ticker, t.operation, t.quantity, t.price, t.portfolioId ?? ''].join('|'); groups.set(k, [...(groups.get(k) || []), t]) }
  const dups = [...groups.values()].filter((g) => g.length > 1)
  out.push(dups.length
    ? check('dup', 'warn', 'Operaciones repetidas', `${dups.length} grupo(s) de operaciones idénticas (misma fecha, activo, cantidad, precio y cartera). Pueden ser ejecuciones legítimas o una carga duplicada.`, dups.map((g) => `${lbl(g[0])} × ${g.length} (${g[0].quantity} u. a ${g[0].price})`))
    : check('dup', 'ok', 'Sin operaciones repetidas', 'No hay operaciones idénticas.'))

  const future = today ? trades.filter((t) => t.date > today) : []
  if (future.length) out.push(check('future', 'warn', 'Operaciones con fecha futura', `${future.length} operación(es) tienen fecha posterior a hoy.`, future.map(lbl)))

  // Tipo de instrumento: un mismo activo no debería figurar como CEDEAR y como acción AR.
  const types = new Map()
  const addT = (tk, ty, src) => { if (!tk || !ty) return; const m = types.get(tk) || new Map(); m.set(src, new Set([...(m.get(src) || []), ty])); types.set(tk, m) }
  for (const t of trades) addT(t.ticker, t.assetType, 'operaciones')
  for (const p of positions || []) addT(p.ticker, p.assetType, 'posiciones registradas')
  const mism = [...types].filter(([, m]) => new Set([...m.values()].flatMap((s) => [...s])).size > 1)
    .map(([tk, m]) => `${tk}: ${[...m].map(([src, s]) => `${src} = ${[...s].join('/')}`).join(' · ')}`)
  out.push(mism.length
    ? check('type', 'warn', 'Tipo de instrumento inconsistente', `${mism.length} activo(s) figuran con distinto tipo (CEDEAR / Acción AR). Afecta a qué panel de precios se consulta y a los filtros por instrumento.`, mism)
    : check('type', 'ok', 'Tipo de instrumento consistente', 'Cada activo tiene el mismo tipo en todas las tablas.'))

  // Posiciones registradas a mano (portfolio_positions) vs. posiciones que resultan de las operaciones.
  if (positions && positions.length) {
    const reg = new Map(positions.map((p) => [`${p.portfolioId ?? 'none'}|${p.ticker}`, p]))
    const calc = new Map(ledger.open.map((p) => [`${p.portfolioId ?? 'none'}|${p.ticker}`, p]))
    const diffs = []; let ok = 0
    for (const [k, c] of calc) {
      const r = reg.get(k); const where = `${c.ticker} (${portfolioName(c.portfolioId)})`
      if (!r) { diffs.push(`${where}: abierta según operaciones (${c.qty} u.) pero no está en posiciones registradas`); continue }
      const dq = Math.abs(r.quantity - c.qty), da = r.avgPrice > 0 ? Math.abs(r.avgPrice - c.avgCost) / r.avgPrice : 0
      if (dq < 1e-6 && da < 0.005) ok++
      else diffs.push(`${where}: cantidad ${c.qty} (operaciones) vs ${r.quantity} (registrada) · costo prom. ${c.avgCost.toFixed(2)} vs ${Number(r.avgPrice).toFixed(2)}`)
    }
    for (const [k, r] of reg) if (!calc.has(k)) diffs.push(`${r.ticker} (${portfolioName(r.portfolioId)}): registrada (${r.quantity} u.) pero según las operaciones está cerrada`)
    out.push(diffs.length
      ? check('recon', 'warn', 'Posiciones registradas vs. operaciones', `${ok} de ${calc.size} posiciones coinciden; ${diffs.length} diferencia(s). La app calcula las posiciones desde tus operaciones.`, diffs)
      : check('recon', 'ok', 'Posiciones registradas coinciden con las operaciones', `${ok} de ${calc.size} posiciones coinciden en cantidad y costo promedio.`))
  } else out.push(check('recon', 'info', 'Posiciones registradas vs. operaciones', 'No hay posiciones registradas para comparar.'))

  // Precios muy alejados de lo habitual para ese activo (posible error de tipeo).
  const byT = new Map()
  for (const t of trades) byT.set(t.ticker, [...(byT.get(t.ticker) || []), t])
  const out2 = []
  for (const [tk, list] of byT) {
    if (list.length < 3) continue
    const med = median(list.map((t) => t.price))
    for (const t of list) { const r = t.price / med; if (r > 4 || r < 0.25) out2.push(`${lbl(t)}: precio ${t.price} vs mediana ${med.toFixed(2)} (×${r.toFixed(1)})`) }
  }
  out.push(out2.length
    ? check('outl', 'info', 'Precios fuera de lo habitual', `${out2.length} operación(es) con un precio mucho mayor o menor que la mediana de ese activo (4 veces o más). Pueden ser movimientos reales o un error de carga: conviene revisarlas.`, out2)
    : check('outl', 'ok', 'Precios dentro de lo habitual', 'Ningún precio se aleja 4 veces o más de la mediana de su activo.'))

  const zero = trades.filter((t) => !(t.fee > 0))
  out.push(zero.length
    ? check('fee', 'info', 'Operaciones sin comisión', `${zero.length} de ${n} operaciones tienen comisión 0: si la hubo, el resultado figura sobrestimado.`, zero.map(lbl))
    : check('fee', 'ok', 'Comisión cargada en todas las operaciones', 'Ninguna operación tiene comisión 0.'))

  if (cauciones.length) {
    const od = today ? cauciones.filter((c) => c.status === 'ACTIVA' && c.endDate < today) : []
    out.push(od.length
      ? check('cau', 'warn', 'Cauciones vencidas sin finalizar', `${od.length} caución(es) figuran como activas pero ya vencieron: marcalas como finalizadas en tu bitácora.`, od.map((c) => `${fmtD(c.startDate)} → ${fmtD(c.endDate)} · ${c.broker} · ${c.currency} ${c.amount}`))
      : check('cau', 'ok', 'Cauciones al día', 'No hay cauciones vencidas sin finalizar.'))
  }

  const order = { warn: 0, info: 1, ok: 2 }
  return out.sort((a, b) => order[a.level] - order[b.level])
}
