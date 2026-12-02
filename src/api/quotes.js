// Cotizaciones de mercado (solo lectura, desde el navegador). Tu base no guarda
// precios actuales, así que se piden a APIs públicas y NO se escriben en la base.
//   · CEDEARs y acciones AR (en ARS): data912  → /live/arg_cedears, /live/arg_stocks
//   · Dólar CCL: DolarAPI (contadoconliqui) y, si falla, data912 → /live/ccl
// data912 es una API pública y gratuita, con demora (no es tiempo real). Los lectores
// son tolerantes con el nombre de los campos y validan los valores; si algo no
// cuadra se descarta y queda la carga manual.
const D912 = 'https://data912.com'
const DOLARAPI = 'https://dolarapi.com/v1/dolares/contadoconliqui'

const toNum = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v)
  return Number.isFinite(n) ? n : null
}
const firstPositive = (o, keys) => {
  for (const k of keys) { const n = toNum(o?.[k]); if (n != null && n > 0) return n }
  return null
}
const rowsOf = (json) => (Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [])

// Panel de precios: [{ symbol, c (último), ... }] -> Map(SYMBOL -> precio en ARS)
export function parsePanel(json) {
  const out = new Map()
  for (const r of rowsOf(json)) {
    const sym = String(r?.symbol ?? r?.ticker ?? r?.s ?? '').toUpperCase().trim()
    const price = firstPositive(r, ['c', 'last', 'price', 'px', 'close'])
    if (sym && price) out.set(sym, price)
  }
  return out
}

// Un CCL razonable para ARS/USD. Fuera de rango se descarta (evita valores absurdos).
export const validCcl = (v) => (v != null && v >= 100 && v <= 100000 ? v : null)

export function parseDolarApi(json) {
  const sell = toNum(json?.venta), buy = toNum(json?.compra)
  const value = validCcl(sell > 0 ? sell : buy > 0 ? buy : null)
  return value ? { value, ts: json?.fechaActualizacion || null } : null
}

export function parseData912Ccl(json) {
  const row = rowsOf(json)[0] ?? (json && typeof json === 'object' ? json : null)
  const value = validCcl(firstPositive(row, ['mark', 'ccl', 'c', 'last', 'price', 'venta', 'close']))
  return value ? { value, ts: row?.date || row?.fecha || null } : null
}

async function getJson(url, ms = 10000) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctl.signal })
    if (!res.ok) throw new Error(`${new URL(url).host} respondió ${res.status}`)
    return await res.json()
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? `${new URL(url).host} no respondió a tiempo` : e.message === 'Failed to fetch' ? `No se pudo conectar con ${new URL(url).host}` : e.message)
  } finally { clearTimeout(t) }
}

// Devuelve lo que se pudo obtener y la lista de errores (nunca lanza).
export async function fetchQuotes({ stocks = false } = {}) {
  const errors = []
  const [ced, stk, dapi] = await Promise.allSettled([
    getJson(`${D912}/live/arg_cedears`),
    stocks ? getJson(`${D912}/live/arg_stocks`) : Promise.resolve(null),
    getJson(DOLARAPI),
  ])
  const cedears = ced.status === 'fulfilled' ? parsePanel(ced.value) : (errors.push(`CEDEARs: ${ced.reason.message}`), new Map())
  const acciones = stk.status === 'fulfilled' ? (stk.value ? parsePanel(stk.value) : new Map()) : (errors.push(`Acciones: ${stk.reason.message}`), new Map())
  if (ced.status === 'fulfilled' && !cedears.size) errors.push('CEDEARs: la respuesta no trajo precios reconocibles')
  let ccl = dapi.status === 'fulfilled' ? parseDolarApi(dapi.value) : null
  let cclSrc = 'DolarAPI'
  if (!ccl) {
    try { ccl = parseData912Ccl(await getJson(`${D912}/live/ccl`)); cclSrc = 'data912' } catch (e) { errors.push(`CCL: ${e.message}`) }
  }
  if (!ccl && !errors.some((e) => e.startsWith('CCL'))) errors.push('CCL: no se pudo obtener una cotización válida')
  return { cedears, acciones, ccl: ccl ? { ...ccl, src: cclSrc } : null, errors }
}
