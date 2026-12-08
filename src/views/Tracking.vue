<script setup>
import { computed, onMounted } from 'vue'
import { useDesk } from '../composables/useDesk.js'
import { usePrices } from '../composables/usePrices.js'
import { consolidateByTicker, valuePositions } from '../domain/positions.js'
import { buildTracking } from '../domain/tracking.js'
import { iso } from '../domain/periods.js'
import { money, pct, plainPct, num } from '../domain/format.js'
import KpiCard from '../components/KpiCard.vue'
import Panel from '../components/Panel.vue'
import DataGrid from '../components/DataGrid.vue'

const { extras, extrasLoading, loadExtras, openPositions, source, sourceLabel } = useDesk()
const P = usePrices()
const today = iso(new Date())
const ex = (k) => extras.value?.[k] ?? []
const ccl = computed(() => P.ccl.value?.value ?? null)

const holdings = computed(() => valuePositions(consolidateByTicker(openPositions.value), P.priceOf, ccl.value, today))
const T = computed(() => buildTracking({ alerts: ex('alerts'), watchlist: ex('watchlist'), checklistTickers: ex('checklistTickers'), checklistIndicators: ex('checklistIndicators'), registered: ex('positions'), holdings: holdings.value, priceOf: P.priceOf, ccl: ccl.value, today }))
const K = computed(() => T.value.kpis)

const tickers = () => {
  const m = new Map()
  for (const p of openPositions.value) m.set(p.ticker, { ticker: p.ticker, assetType: p.assetType })
  for (const p of ex('positions')) if (!m.has(p.ticker)) m.set(p.ticker, { ticker: p.ticker, assetType: p.assetType })
  for (const s of [...ex('alerts').map((a) => a.ticker), ...ex('watchlist').map((w) => w.symbol)]) { const t = String(s).toUpperCase(); if (!m.has(t)) m.set(t, { ticker: t, assetType: 'CEDEAR' }) }
  return [...m.values()]
}
const refresh = () => P.refresh(tickers())
onMounted(async () => {
  await loadExtras()
  const last = P.state.value.lastFetch
  if ((!last || Date.now() - Date.parse(last) > 30 * 60 * 1000) && sourceLabel.value !== 'datos de muestra' && tickers().length) refresh()
})
const fmtTs = (s) => (s ? new Date(s).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '')

const pct1 = (v) => pct(v, 1), usd = (v) => money(v, 'USD'), ars = (v) => money(v, 'ARS'), score = (v) => plainPct(v)
const sgn = (v) => (v > 0 ? '+' : '') + (v * 100).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%'
const ALERT_COLS = [
  { key: 'ticker', label: 'Activo', type: 'text' }, { key: 'type', label: 'Tipo', type: 'text' }, { key: 'level', label: 'Nivel (USD)', type: 'num', format: (v) => num(v, 2) },
  { key: 'status', label: 'Estado', type: 'text' }, { key: 'distance', label: 'Distancia al nivel', type: 'num', format: sgn }, { key: 'implied', label: 'Precio estimado (USD)', type: 'num', format: (v) => num(v, 2) },
  { key: 'held', label: 'En cartera', type: 'text' }, { key: 'qty', label: 'Cantidad', type: 'num', sensitive: true }, { key: 'pctUSD', label: 'Rend. USD', type: 'num', format: pct1 },
  { key: 'created', label: 'Creada', type: 'date' }, { key: 'age', label: 'Días', type: 'num' },
]
const WATCH_COLS = [
  { key: 'order', label: '#', type: 'num' }, { key: 'symbol', label: 'Símbolo', type: 'text' }, { key: 'created', label: 'Agregado', type: 'date' }, { key: 'age', label: 'Días', type: 'num' },
  { key: 'held', label: 'En cartera', type: 'text' }, { key: 'qty', label: 'Cantidad', type: 'num', sensitive: true }, { key: 'pctUSD', label: 'Rend. USD', type: 'num', format: pct1 },
  { key: 'alerts', label: 'Alertas', type: 'text' }, { key: 'checklist', label: 'Checklist', type: 'num', format: score },
  { key: 'priceARS', label: 'CEDEAR (ARS)', type: 'num', format: ars }, { key: 'priceUSD', label: 'CEDEAR (USD)', type: 'num', format: usd }, { key: 'implied', label: 'Acción estimada (USD)', type: 'num', format: (v) => num(v, 2) },
]
const CHECK_COLS = [
  { key: 'symbol', label: 'Símbolo', type: 'text' }, { key: 'sector', label: 'Sector', type: 'text' }, { key: 'score', label: 'Puntaje', type: 'num', format: score },
  { key: 'checked', label: 'Marcados', type: 'num' }, { key: 'total', label: 'Indicadores', type: 'num' }, { key: 'held', label: 'En cartera', type: 'text' }, { key: 'watched', label: 'En watchlist', type: 'text' }, { key: 'alerts', label: 'Alertas', type: 'text' },
]
</script>

<template>
  <div>
    <p class="note pad">Tus <b>alertas, watchlist y checklist</b> cruzados con lo que tenés en cartera (solo lectura). «En cartera» respeta la cartera y el instrumento de la barra superior. Las alertas guardan un nivel en USD de la acción de EE. UU.: para compararlo se <b>estima</b> su precio como precio del CEDEAR ÷ CCL × ratio (el ratio sale de tus posiciones registradas), con cotización demorada. Sirve para ver cuánto falta, no para operar.</p>
    <p v-if="source === 'file' && !extras" class="warn">Para ver esta pantalla con archivos importados, sumá <code>alerts.csv</code>, <code>watchlist_us.csv</code> y <code>checklist_tickers.csv</code> / <code>checklist_indicators.csv</code> del backup.</p>

    <Panel title="Cotizaciones">
      <template #actions><button class="ghost" :disabled="P.loading.value" @click="refresh">{{ P.loading.value ? 'Actualizando…' : 'Actualizar cotizaciones' }}</button></template>
      <p class="quote-line">CCL de referencia: <b>{{ ccl ? num(ccl, 2) : 'sin dato' }}</b><template v-if="P.ccl.value"> ({{ P.ccl.value.src === 'manual' ? 'cargado a mano' : P.ccl.value.src }})</template> · <template v-if="P.state.value.lastFetch">última actualización {{ fmtTs(P.state.value.lastFetch) }}</template><template v-else>sin actualizar todavía</template> · precios de data912, con demora. Para cargar un precio o el CCL a mano, usá la pantalla <router-link to="/posiciones">Posiciones</router-link>.</p>
      <p v-for="e in P.errors.value" :key="e" class="warn">No se pudo actualizar: {{ e }}.</p>
    </Panel>

    <p v-if="extrasLoading && !extras" class="empty">Leyendo alertas, watchlist y checklist…</p>
    <template v-else>
      <div class="kpi-grid k5">
        <KpiCard label="Alertas" :value="String(K.alerts)" :sub="`${K.pending} pendientes · ${K.triggered} disparadas`" help="Alertas guardadas en tu base." />
        <KpiCard label="Superadas sin marcar" :value="String(K.reachedUnmarked)" :tone="K.reachedUnmarked ? 'loss' : ''" :sub="K.priced ? `Con precio estimado: ${K.priced} de ${K.alerts}` : 'Sin precios estimados todavía'" help="Objetivo o stop cuyo nivel ya cruzó el precio estimado, pero que figuran como no disparadas. Es una estimación: revisalo con el precio real." />
        <KpiCard label="Alertas sobre activos en cartera" :value="String(K.alertsOnHeld)" :sub="`de ${K.alerts}`" />
        <KpiCard label="Watchlist" :value="String(K.watch)" :sub="`${K.watchHeld} ya en cartera`" />
        <KpiCard label="Checklist" :value="String(K.check)" :sub="`Puntaje promedio ${plainPct(K.avgScore)} · ${K.checkHeld} en cartera`" help="Puntaje = peso de los indicadores marcados ÷ peso total de cada ticker." />
      </div>
      <Panel title="Alertas" note="Distancia = nivel ÷ precio estimado − 1. Objetivo: se supera con precio ≥ nivel; stop loss: con precio ≤ nivel; entrada: solo se informa la distancia.">
        <DataGrid :rows="T.alertRows" :columns="ALERT_COLS" name="alertas_seguimiento" empty="No hay alertas cargadas." />
      </Panel>
      <Panel title="Watchlist" note="«CEDEAR» es el precio del CEDEAR si figura en el panel de data912; «Acción estimada» requiere el ratio de una posición registrada.">
        <DataGrid :rows="T.watchRows" :columns="WATCH_COLS" name="watchlist_seguimiento" empty="La watchlist está vacía." />
      </Panel>
      <Panel title="Checklist por ticker" note="Ordená por puntaje para ver qué tan completos están tus análisis, y cuáles ya tenés en cartera.">
        <DataGrid :rows="T.checkRows" :columns="CHECK_COLS" name="checklist_seguimiento" empty="No hay tickers en el checklist." />
      </Panel>
    </template>
  </div>
</template>
