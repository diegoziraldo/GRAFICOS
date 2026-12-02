import { ref, computed } from 'vue'
import { fetchQuotes, validCcl } from '../api/quotes.js'

// Cotizaciones de hoy. Viven SOLO en este navegador (localStorage): no se escriben en tu base.
// Un precio cargado a mano tiene prioridad sobre el automático hasta que lo quites.
const KEY = 'tpd.quotes.v1'
const blank = () => ({ manual: {}, auto: {}, cclManual: null, cclAuto: null, lastFetch: null })
const load = () => { try { return { ...blank(), ...(JSON.parse(localStorage.getItem(KEY)) || {}) } } catch { return blank() } }
const state = ref(load())
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state.value)) } catch { /* sin storage: queda en memoria */ } }

const loading = ref(false)
const errors = ref([])
const missing = ref([])
const updated = ref(0)

const priceOf = (ticker) => {
  const t = String(ticker).toUpperCase()
  const m = state.value.manual[t]
  if (m > 0) return { price: m, src: 'manual', ts: null }
  const a = state.value.auto[t]
  return a?.price > 0 ? { price: a.price, src: 'auto', ts: a.ts } : null
}
const ccl = computed(() => {
  if (state.value.cclManual > 0) return { value: state.value.cclManual, src: 'manual', ts: null }
  const a = state.value.cclAuto
  return a?.value > 0 ? { value: a.value, src: a.src || 'auto', ts: a.ts || state.value.lastFetch } : null
})

function setManualPrice(ticker, value) {
  const t = String(ticker).toUpperCase(), n = Number(value)
  const manual = { ...state.value.manual }
  if (value === '' || value == null || !(n > 0)) delete manual[t]; else manual[t] = n
  state.value = { ...state.value, manual }; save()
}
function setManualCcl(value) {
  const n = validCcl(Number(value))
  state.value = { ...state.value, cclManual: value === '' || value == null ? null : n }; save()
}

// tickers: [{ ticker, assetType }] de las posiciones abiertas a valuar.
async function refresh(tickers) {
  loading.value = true; errors.value = []; missing.value = []; updated.value = 0
  try {
    const q = await fetchQuotes({ stocks: tickers.some((t) => t.assetType === 'ACCION_AR') })
    const now = new Date().toISOString()
    const auto = { ...state.value.auto }
    for (const t of tickers) {
      const sym = String(t.ticker).toUpperCase()
      const p = (t.assetType === 'ACCION_AR' ? q.acciones : q.cedears).get(sym)
      if (p) { auto[sym] = { price: p, ts: now }; updated.value++ } else if (!priceOf(sym)) missing.value.push(sym)
    }
    state.value = { ...state.value, auto, cclAuto: q.ccl ? { value: q.ccl.value, src: q.ccl.src, ts: q.ccl.ts || now } : state.value.cclAuto, lastFetch: now }
    errors.value = q.errors; save()
  } finally { loading.value = false }
}
const clearAll = () => { state.value = blank(); save(); errors.value = []; missing.value = []; updated.value = 0 }

export function usePrices() {
  return { state, ccl, loading, errors, missing, updated, priceOf, setManualPrice, setManualCcl, refresh, clearAll }
}
