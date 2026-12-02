<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useDesk } from '../composables/useDesk.js'
import { usePrices } from '../composables/usePrices.js'
import { consolidateByTicker, valuePositions, positionTotals, parseQuery, matchesQuery } from '../domain/positions.js'
import { iso } from '../domain/periods.js'
import { money, signedMoney, pct, plainPct, num, qty, date, tone } from '../domain/format.js'
import { C, baseOptions } from '../components/chartTheme.js'
import KpiCard from '../components/KpiCard.vue'
import Panel from '../components/Panel.vue'
import ChartCanvas from '../components/ChartCanvas.vue'

const { openPositions, portfolioName, sourceLabel } = useDesk()
const P = usePrices()
const today = iso(new Date())
const typeSel = ref('CEDEAR')   // CEDEAR | ACCION_AR | all
const view = ref('position')    // position | ticker
const sortKey = ref('weight'), dir = ref(-1)
const query = ref(''), pfSel = ref('all'), searchEl = ref(null)

const countOf = (t) => openPositions.value.filter((p) => p.assetType === t).length
const typed = computed(() => openPositions.value.filter((p) => typeSel.value === 'all' || p.assetType === typeSel.value))
// Carteras que tienen posiciones abiertas del instrumento elegido (con cuántas).
const pfOptions = computed(() => {
  const c = new Map()
  for (const p of typed.value) { const k = String(p.portfolioId ?? 'none'); c.set(k, (c.get(k) || 0) + 1) }
  return [...c].map(([value, n]) => ({ value, n, label: portfolioName(value === 'none' ? null : Number(value)) })).sort((a, b) => a.label.localeCompare(b.label))
})
const effPf = computed(() => (pfOptions.value.some((o) => o.value === pfSel.value) ? pfSel.value : 'all'))
const terms = computed(() => parseQuery(query.value))
const base = computed(() => typed.value.filter((p) => (effPf.value === 'all' || String(p.portfolioId ?? 'none') === effPf.value) && matchesQuery(p.ticker, terms.value)))
const filtering = computed(() => terms.value.length > 0 || effPf.value !== 'all')
const clearFilters = () => { query.value = ''; pfSel.value = 'all' }
// Atajos: "/" enfoca la búsqueda, Esc la limpia.
const onKey = (e) => {
  if (e.key === '/' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) { e.preventDefault(); searchEl.value?.focus() }
}
const list = computed(() => (view.value === 'ticker' ? consolidateByTicker(base.value) : base.value))
const cclValue = computed(() => P.ccl.value?.value ?? null)
const rows = computed(() => valuePositions(list.value, P.priceOf, cclValue.value, today))
const totals = computed(() => positionTotals(rows.value, cclValue.value))

const sorted = computed(() => [...rows.value].sort((a, b) => {
  const x = a[sortKey.value], y = b[sortKey.value]
  if (x == null && y == null) return 0
  if (x == null) return 1
  if (y == null) return -1
  return (x < y ? -1 : x > y ? 1 : 0) * dir.value
}))
const sortBy = (k) => { dir.value = sortKey.value === k ? -dir.value : -1; sortKey.value = k }

const dup = computed(() => { const c = {}; for (const r of rows.value) c[r.ticker] = (c[r.ticker] || 0) + 1; return c })
const pfText = (r) => (view.value === 'ticker' ? r.portfolioIds.map((id) => portfolioName(id)).join(', ') : portfolioName(r.portfolioId))
const rowLabel = (r) => (dup.value[r.ticker] > 1 && view.value === 'position' ? `${r.ticker} · ${portfolioName(r.portfolioId)}` : r.ticker)
const srcOf = (t) => P.priceOf(t)?.src ?? null

const fmtTs = (iso8601) => (iso8601 ? new Date(iso8601).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '')
const tickersToQuote = () => [...new Map(openPositions.value.map((p) => [p.ticker, { ticker: p.ticker, assetType: p.assetType }])).values()]
const refresh = () => P.refresh(tickersToQuote())

onMounted(() => {
  window.addEventListener('keydown', onKey)
  if (!countOf('CEDEAR') && openPositions.value.length) typeSel.value = 'all'
  const last = P.state.value.lastFetch
  const stale = !last || Date.now() - Date.parse(last) > 30 * 60 * 1000
  // Con los datos de muestra los costos son inventados: no se mezclan con cotizaciones reales.
  if (stale && openPositions.value.length && sourceLabel.value !== 'datos de muestra') refresh()
})

onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const chartRows = computed(() => rows.value.filter((r) => r.pctUSD != null).sort((a, b) => b.pctUSD - a.pctUSD))
const chartHeight = computed(() => Math.max(170, chartRows.value.length * 26 + 56))
const barCfg = computed(() => {
  const o = baseOptions('USD')
  o.indexAxis = 'y'
  o.interaction = { mode: 'nearest', axis: 'y', intersect: false }
  o.scales = {
    x: { ticks: { callback: (v) => `${(v * 100).toFixed(0)}%` } },
    y: { grid: { display: false }, ticks: { autoSkip: false } },
  }
  o.plugins.tooltip.callbacks = {
    title: (it) => rowLabel(chartRows.value[it[0].dataIndex]),
    label: (c) => ` Rendimiento en USD: ${pct(c.parsed.x)}`,
    afterLabel: (c) => { const r = chartRows.value[c.dataIndex]; return [`Resultado: ${signedMoney(r.pnlUSD, 'USD')}`, `Invertido: ${money(r.investedUSD, 'USD')} → Valor: ${money(r.valueUSD, 'USD')}`] },
  }
  return { type: 'bar', data: { labels: chartRows.value.map(rowLabel), datasets: [{ data: chartRows.value.map((r) => r.pctUSD), backgroundColor: chartRows.value.map((r) => (r.pctUSD >= 0 ? C.gain : C.loss)), borderRadius: 2 }] }, options: o }
})

const COLS = [['ticker', 'Activo', 'l'], ['pf', 'Cartera', 'l'], ['qty', 'Cantidad'], ['avgCost', 'Costo prom. ARS'], ['price', 'Precio hoy ARS'], ['cclBuy', 'CCL compra'],
  ['investedUSD', 'Invertido USD'], ['valueUSD', 'Valor USD'], ['pnlUSD', 'Resultado USD'], ['pctUSD', 'Rend. USD'], ['pnlARS', 'Resultado ARS'], ['pctARS', 'Rend. ARS'], ['daysOpen', 'Días abierta'], ['weight', 'Peso']]
</script>

<template>
  <div>
    <p class="note pad">Estado de tus posiciones <b>a hoy</b>: no depende del período de la barra superior. Tu base no guarda cotizaciones, así que los precios se piden a data912 (con demora) y se guardan solo en este navegador.</p>
    <details class="how">
      <summary>Cómo se calcula el rendimiento en dólares</summary>
      <p><b>Costo en USD:</b> cada compra convertida con su propio CCL (el cargado en la operación), más comisiones. <b>Valor en USD:</b> cantidad × precio de hoy en ARS ÷ CCL de hoy; es lo que obtendrías vendiendo hoy y pasando a dólares, sin comisión de venta. <b>Rendimiento</b> = (valor − costo) ÷ costo. Si el dólar subió desde tus compras, rendís más en pesos que en dólares. Los totales en USD incluyen solo las posiciones con precio, con CCL de hoy y con CCL en todas sus compras.</p>
    </details>

    <Panel title="Cotizaciones de hoy">
      <template #actions>
        <button class="ghost" :disabled="P.loading.value" @click="refresh">{{ P.loading.value ? 'Actualizando…' : 'Actualizar cotizaciones' }}</button>
      </template>
      <div class="quote-bar">
        <label>Dólar CCL de hoy (ARS por USD)
          <span class="inline"><input class="px-input" :class="P.ccl.value?.src === 'manual' ? 'manual' : P.ccl.value ? 'auto' : ''" type="number" step="any" min="0" inputmode="decimal" aria-label="CCL de hoy" :value="cclValue ?? ''" @change="P.setManualCcl($event.target.value)" />
            <button v-if="P.ccl.value?.src === 'manual'" class="ghost small" @click="P.setManualCcl('')">Usar automático</button></span>
          <small class="sub">{{ P.ccl.value ? (P.ccl.value.src === 'manual' ? 'Cargado a mano' : `${P.ccl.value.src}${fmtTs(P.ccl.value.ts) ? ' · ' + fmtTs(P.ccl.value.ts) : ''}`) : 'Sin dato: cargalo o actualizá' }}</small>
        </label>
        <div class="quote-status">
          <span v-if="P.state.value.lastFetch">Última actualización: <b>{{ fmtTs(P.state.value.lastFetch) }}</b><template v-if="P.updated.value"> · {{ P.updated.value }} precio(s) obtenidos</template></span>
          <span v-else>Todavía no se actualizaron cotizaciones.</span>
          <small class="sub">Los precios de data912 tienen demora y no son en tiempo real. Podés corregir cualquier precio a mano en la tabla.</small>
        </div>
      </div>
      <p v-for="e in P.errors.value" :key="e" class="warn">No se pudo actualizar: {{ e }}. Podés cargar los valores a mano.</p>
    </Panel>

    <div class="pos-controls">
      <div class="search-box">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        <input ref="searchEl" v-model="query" type="search" placeholder="Buscar activo (AAPL, NVDA…)" aria-label="Buscar activo" autocomplete="off" spellcheck="false" @keydown.esc="query = ''" />
        <button v-if="query" class="x-btn clear" aria-label="Borrar búsqueda" @click="query = ''; searchEl.focus()">×</button>
      </div>
      <select v-model="pfSel" aria-label="Filtrar por cartera" class="pf-select">
        <option value="all">Todas las carteras</option>
        <option v-for="o in pfOptions" :key="o.value" :value="o.value">{{ o.label }} ({{ o.n }})</option>
      </select>
      <div class="seg" role="group" aria-label="Instrumento">
        <button :class="{ on: typeSel === 'CEDEAR' }" @click="typeSel = 'CEDEAR'">CEDEARs ({{ countOf('CEDEAR') }})</button>
        <button :class="{ on: typeSel === 'ACCION_AR' }" @click="typeSel = 'ACCION_AR'">Acciones AR ({{ countOf('ACCION_AR') }})</button>
        <button :class="{ on: typeSel === 'all' }" @click="typeSel = 'all'">Todos</button>
      </div>
      <div class="seg" role="group" aria-label="Vista">
        <button :class="{ on: view === 'position' }" @click="view = 'position'">Por cartera</button>
        <button :class="{ on: view === 'ticker' }" @click="view = 'ticker'">Consolidado por activo</button>
      </div>
    </div>
    <p v-if="filtering" class="filter-note">Filtro activo: {{ base.length }} de {{ typed.length }} posición(es). Los totales y el gráfico se calculan solo con lo filtrado. <button class="link-btn" @click="clearFilters">Limpiar filtros</button></p>

    <p v-if="!rows.length" class="empty">{{ filtering ? 'Ninguna posición coincide con la búsqueda o la cartera elegida.' : 'No hay posiciones abiertas con los filtros actuales.' }}<br /><button v-if="filtering" class="ghost" style="margin-top:10px" @click="clearFilters">Limpiar filtros</button></p>
    <template v-else>
      <p v-if="!cclValue" class="warn">Falta el dólar CCL de hoy: cargalo arriba o tocá «Actualizar cotizaciones». Sin él no se puede calcular el valor en dólares (el rendimiento en pesos sí se muestra).</p>
      <p v-if="totals.noPrice.length" class="warn">Sin precio de hoy: {{ totals.noPrice.join(', ') }}. Cargalo a mano en la tabla; mientras tanto no entra en los totales.</p>
      <p v-if="totals.noBuyCcl.length" class="warn">Sin CCL en alguna compra de: {{ totals.noBuyCcl.join(', ') }}. No se puede calcular su costo en dólares, así que se muestra solo en pesos.</p>

      <div class="kpi-grid k4">
        <KpiCard label="Invertido (USD, a costo)" :value="money(totals.investedUSD, 'USD')" :sub="`${totals.usdOk} de ${totals.count} posiciones valuadas`" help="Costo de adquisición en USD: cada compra convertida con su propio CCL, más comisiones. Solo posiciones con precio y CCL." />
        <KpiCard label="Valor actual (USD)" :value="money(totals.valueUSD, 'USD')" help="Cantidad × precio de hoy en ARS ÷ CCL de hoy, sobre las mismas posiciones." />
        <KpiCard label="Resultado no realizado (USD)" :value="signedMoney(totals.pnlUSD, 'USD')" :tone="totals.usdOk ? tone(totals.pnlUSD) : ''" :sub="totals.usdOk ? pct(totals.pctUSD) + ' sobre lo invertido' : 'Sin posiciones valuadas'" help="Valor actual − invertido, en dólares. No incluye la comisión de venta." />
        <KpiCard label="Rendimiento en USD" :value="totals.usdOk ? pct(totals.pctUSD) : '—'" :tone="totals.usdOk ? tone(totals.pctUSD) : ''" :sub="totals.priced ? 'En pesos: ' + pct(totals.pctARS) : ''" help="Resultado ÷ invertido. Si el dólar subió desde tus compras, el rendimiento en pesos supera al de dólares." />
        <KpiCard label="Resultado en pesos (ARS)" :value="totals.priced ? signedMoney(totals.pnlARS, 'ARS') : '—'" :tone="totals.priced ? tone(totals.pnlARS) : ''" :sub="totals.priced ? `${totals.priced} posición(es) con precio` : ''" help="Valor actual − costo en ARS, de las posiciones con precio." />
        <KpiCard label="CCL de compra vs. hoy" :value="totals.cclBuyAvg ? num(totals.cclBuyAvg, 0) : '—'" :sub="cclValue && totals.cclBuyAvg ? `Hoy ${num(cclValue, 0)} (${pct(totals.cclVsBuy, 1)})` : 'Falta el CCL de hoy'" help="CCL efectivo promedio de tus compras abiertas (ponderado por capital) frente al de hoy." />
        <KpiCard label="Mejor / peor posición (USD)" :value="totals.best ? `${totals.best.ticker} ${pct(totals.best.pctUSD, 1)}` : '—'" :sub="totals.worst ? `Peor: ${totals.worst.ticker} ${pct(totals.worst.pctUSD, 1)}` : ''" :tone="totals.best ? tone(totals.best.pctUSD) : ''" help="Rendimiento en USD más alto y más bajo entre las posiciones valuadas." />
        <KpiCard label="Antigüedad promedio" :value="totals.avgDays != null ? num(totals.avgDays, 0) + ' días' : '—'" help="Días desde que se abrió cada posición, ponderado por capital invertido." />
      </div>

      <Panel title="Rendimiento en USD por posición" note="Cada barra es lo que va ganando o perdiendo cada posición en dólares, sobre lo que invertiste en ella.">
        <ChartCanvas v-if="chartRows.length" :config="barCfg" :height="chartHeight" />
        <p v-else class="empty">Cargá el CCL de hoy y los precios para ver el rendimiento en dólares.</p>
      </Panel>

      <Panel :title="`Posiciones abiertas (${rows.length})`" note="Tocá un encabezado para ordenar. El precio de hoy se puede editar: lo que escribís tiene prioridad sobre el automático (punto amarillo; verde = automático).">
        <div class="table-wrap">
          <table class="dense sortable">
            <thead><tr><th v-for="c in COLS" :key="c[0]" :class="{ r: c[2] !== 'l' }" @click="sortBy(c[0])">{{ c[1] }}<i v-if="sortKey === c[0]">{{ dir > 0 ? ' ▲' : ' ▼' }}</i></th></tr></thead>
            <tbody>
              <tr v-for="r in sorted" :key="r.key">
                <td><router-link :to="`/activos/${r.ticker}`">{{ r.ticker }}</router-link><small class="sub blk">{{ r.assetType === 'CEDEAR' ? 'CEDEAR' : 'Acción AR' }}</small></td>
                <td>{{ pfText(r) }}</td>
                <td class="r num">{{ qty(r.qty) }}</td>
                <td class="r num">{{ money(r.avgCost) }}</td>
                <td class="r"><span class="px-cell"><i v-if="srcOf(r.ticker)" class="src-dot" :class="srcOf(r.ticker)" :title="srcOf(r.ticker) === 'manual' ? 'Cargado a mano' : 'Automático (data912)'" />
                  <input class="px-input" :class="srcOf(r.ticker)" type="number" step="any" min="0" inputmode="decimal" :aria-label="`Precio de hoy de ${r.ticker}`" :value="r.price ?? ''" placeholder="—" @change="P.setManualPrice(r.ticker, $event.target.value)" />
                  <button v-if="srcOf(r.ticker) === 'manual'" class="x-btn" title="Quitar el precio manual" aria-label="Quitar el precio manual" @click="P.setManualPrice(r.ticker, '')">×</button></span></td>
                <td class="r num">{{ r.cclBuy ? num(r.cclBuy, 0) : '—' }}</td>
                <td class="r num">{{ r.investedUSD != null ? money(r.investedUSD, 'USD') : 'Sin CCL' }}</td>
                <td class="r num">{{ money(r.valueUSD, 'USD') }}</td>
                <td class="r num strong" :class="tone(r.pnlUSD)">{{ signedMoney(r.pnlUSD, 'USD') }}</td>
                <td class="r num strong" :class="tone(r.pctUSD)">{{ pct(r.pctUSD) }}</td>
                <td class="r num" :class="tone(r.pnlARS)">{{ signedMoney(r.pnlARS, 'ARS') }}</td>
                <td class="r num" :class="tone(r.pctARS)">{{ pct(r.pctARS) }}</td>
                <td class="r num">{{ r.daysOpen ?? '—' }}</td>
                <td class="r num">{{ plainPct(r.weight) }}</td>
              </tr>
            </tbody>
            <tfoot><tr>
              <td colspan="6">Total ({{ totals.usdOk }} posiciones con precio y CCL)</td>
              <td class="r num">{{ money(totals.investedUSD, 'USD') }}</td><td class="r num">{{ money(totals.valueUSD, 'USD') }}</td>
              <td class="r num" :class="tone(totals.pnlUSD)">{{ totals.usdOk ? signedMoney(totals.pnlUSD, 'USD') : '—' }}</td><td class="r num" :class="tone(totals.pctUSD)">{{ totals.usdOk ? pct(totals.pctUSD) : '—' }}</td>
              <td class="r num" :class="tone(totals.pnlARS)">{{ totals.priced ? signedMoney(totals.pnlARS, 'ARS') : '—' }}</td><td class="r num" :class="tone(totals.pctARS)">{{ totals.priced ? pct(totals.pctARS) : '—' }}</td>
              <td colspan="2"></td>
            </tr></tfoot>
          </table>
        </div>
      </Panel>
    </template>
  </div>
</template>
