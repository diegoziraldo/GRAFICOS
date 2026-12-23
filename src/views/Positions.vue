<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useDesk } from '../composables/useDesk.js'
import { usePrices } from '../composables/usePrices.js'
import { consolidateByTicker, valuePositions, dualTotals, parseQuery, matchesQuery, sectorMapFromTrades } from '../domain/positions.js'
import { iso } from '../domain/periods.js'
import { money, signedMoney, pct, plainPct, num, qty, date, tone } from '../domain/format.js'
import { downloadCsv } from '../domain/csv.js'
import { C, baseOptions } from '../components/chartTheme.js'
import KpiCard from '../components/KpiCard.vue'
import Panel from '../components/Panel.vue'
import ChartCanvas from '../components/ChartCanvas.vue'

const { openPositions, portfolioName, sourceLabel, trades } = useDesk()
const P = usePrices()
const today = iso(new Date())
const typeSel = ref('CEDEAR')   // CEDEAR | ACCION_AR | all
const view = ref('position')    // position | ticker
const sortKey = ref('weight'), dir = ref(-1)
const query = ref(''), searchEl = ref(null)

const countOf = (t) => openPositions.value.filter((p) => p.assetType === t).length
const typed = computed(() => openPositions.value.filter((p) => typeSel.value === 'all' || p.assetType === typeSel.value))
const terms = computed(() => parseQuery(query.value))
const base = computed(() => typed.value.filter((p) => matchesQuery(p.ticker, terms.value)))
const filtering = computed(() => terms.value.length > 0)
const clearFilters = () => { query.value = '' }
// Atajos: "/" enfoca la búsqueda, Esc la limpia.
const onKey = (e) => {
  if (e.key === '/' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) { e.preventDefault(); searchEl.value?.focus() }
}
const list = computed(() => (view.value === 'ticker' ? consolidateByTicker(base.value) : base.value))
const cclValue = computed(() => P.ccl.value?.value ?? null)
const sectorMap = computed(() => sectorMapFromTrades(trades.value))
const sectorOf = (tk) => sectorMap.value.get(tk) ?? 'Sin sector'
const withSector = (rs) => rs.map((r) => ({ ...r, sector: sectorOf(r.ticker) }))
const rows = computed(() => withSector(valuePositions(list.value, P.priceOf, cclValue.value, today)).map((r) => ({ ...r, pf: pfText(r) })))
const D = computed(() => dualTotals(rows.value, cclValue.value))
const fxText = computed(() => {
  const v = D.value.valued, m = D.value.fx.move
  if (!v.count || m == null) return ''
  return `Entre tus compras y hoy el dólar CCL se movió ${pct(m, 1)}: por eso, sobre las ${v.count} posiciones valuadas, rendís ${pct(v.pctARS)} en pesos y ${pct(v.pctUSD)} en dólares. ` + (m > 0 ? 'El dólar subió: una parte de lo que ganás en pesos no es ganancia real en dólares.' : m < 0 ? 'El dólar bajó: tu rendimiento en dólares es mayor que en pesos.' : '')
})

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

const BLUE = '#4d83ff', AMBER = '#f0b429' // azul = pesos, amarillo = dólares (en todo el gráfico)

// Cuánto se movió cada posición: pesos vs. dólares.
const chartRows = computed(() => rows.value.filter((r) => r.pctARS != null).sort((a, b) => (b.pctUSD ?? b.pctARS) - (a.pctUSD ?? a.pctARS)))
const chartHeight = computed(() => Math.max(200, chartRows.value.length * 34 + 70))
const dualCfg = computed(() => {
  const L = chartRows.value
  const o = baseOptions('USD')
  o.indexAxis = 'y'
  o.interaction = { mode: 'nearest', axis: 'y', intersect: false }
  o.scales = { x: { ticks: { callback: (v) => `${(v * 100).toFixed(0)}%` } }, y: { grid: { display: false }, ticks: { autoSkip: false } } }
  o.plugins.legend = { display: true, labels: { usePointStyle: true, boxWidth: 8 } }
  o.plugins.tooltip.callbacks = {
    title: (it) => rowLabel(L[it[0].dataIndex]),
    label: (c) => { const r = L[c.dataIndex]; return c.datasetIndex === 0 ? ` En pesos: ${pct(r.pctARS)} (${signedMoney(r.pnlARS, 'ARS')})` : ` En dólares: ${r.pctUSD == null ? 'sin dato' : `${pct(r.pctUSD)} (${signedMoney(r.pnlUSD, 'USD')})`}` },
    afterBody: (it) => { const r = L[it[0].dataIndex]; return [`Invertido: ${money(r.invested, 'ARS')} · ${r.investedUSD != null ? money(r.investedUSD, 'USD') : 'sin CCL de compra'}`, `Dólar CCL: ${r.cclBuy ? num(r.cclBuy, 0) : '—'} → ${cclValue.value ? num(cclValue.value, 0) : '—'}`] },
  }
  return { type: 'bar', data: { labels: L.map(rowLabel), datasets: [
    { label: 'En pesos (ARS)', data: L.map((r) => r.pctARS), backgroundColor: BLUE, borderRadius: 2 },
    { label: 'En dólares (USD)', data: L.map((r) => r.pctUSD), backgroundColor: AMBER, borderRadius: 2 },
  ] }, options: o }
})

// Exposición: % del valor actual (solo posiciones con precio y CCL de hoy), siempre sobre posiciones por cartera.
const posRows = computed(() => withSector(valuePositions(base.value, P.priceOf, cclValue.value, today)))
function expo(keyFn) {
  const m = new Map(); let tot = 0
  for (const r of posRows.value) { if (r.valueUSD == null) continue; const k = keyFn(r); const g = m.get(k) || { usd: 0, ars: 0 }; g.usd += r.valueUSD; g.ars += r.valueARS; m.set(k, g); tot += r.valueUSD }
  return [...m].map(([k, g]) => ({ k, v: g.usd, ars: g.ars, pct: tot > 0 ? g.usd / tot : 0 })).sort((a, b) => b.v - a.v)
}
const bySector = computed(() => expo((r) => r.sector))
const byPf = computed(() => expo((r) => portfolioName(r.portfolioId)))
const expoCfg = (list) => {
  const o = baseOptions('USD'); o.indexAxis = 'y'
  o.scales = { x: { ticks: { callback: (v) => `${(v * 100).toFixed(0)}%` } }, y: { grid: { display: false }, ticks: { autoSkip: false } } }
  o.plugins.tooltip.callbacks = { label: (c) => ` ${plainPct(list[c.dataIndex].pct)} del valor actual`, afterLabel: (c) => [`En dólares: ${money(list[c.dataIndex].v, 'USD')}`, `En pesos: ${money(list[c.dataIndex].ars, 'ARS')}`] }
  return { type: 'bar', data: { labels: list.map((x) => x.k), datasets: [{ data: list.map((x) => x.pct), backgroundColor: C.accent, borderRadius: 2 }] }, options: o }
}
const sectorCfg = computed(() => expoCfg(bySector.value)), pfCfg = computed(() => expoCfg(byPf.value))
const expoH = (l) => Math.max(130, l.length * 30 + 50)

function exportCsv() {
  const r2 = (v) => (v == null ? '' : Math.round(v * 100) / 100), p2 = (v) => (v == null ? '' : r2(v * 100))
  downloadCsv('posiciones_abiertas.csv',
    ['Activo', 'Instrumento', 'Cartera', 'Sector', 'Cantidad', 'Costo prom. ARS', 'Precio hoy ARS', 'Invertido ARS', 'Valor ARS', 'Resultado ARS', 'Rend. ARS %', 'CCL compra', 'Invertido USD', 'Valor USD', 'Resultado USD', 'Rend. USD %', 'Días abierta', 'Peso %'],
    sorted.value.map((r) => [r.ticker, r.assetType, r.pf, r.sector, r.qty, r2(r.avgCost), r.price ?? '', r2(r.invested), r2(r.valueARS), r2(r.pnlARS), p2(r.pctARS), r2(r.cclBuy), r2(r.investedUSD), r2(r.valueUSD), r2(r.pnlUSD), p2(r.pctUSD), r.daysOpen ?? '', p2(r.weight)]))
}

// Cada medida muestra pesos y dólares en la misma celda (uno debajo del otro).
const PAIRS = [{ label: 'Invertido', ars: 'invested', usd: 'investedUSD' }, { label: 'Valor actual', ars: 'valueARS', usd: 'valueUSD' }, { label: 'Resultado', ars: 'pnlARS', usd: 'pnlUSD' }, { label: 'Rend.', ars: 'pctARS', usd: 'pctUSD' }]
const ind = (k) => (sortKey.value === k ? (dir.value > 0 ? ' ▲' : ' ▼') : '')
</script>

<template>
  <div>
    <p class="note pad">Estado de tus posiciones <b>a hoy</b>: no depende del período de la barra superior. Tu base no guarda cotizaciones, así que los precios se piden a data912 (con demora) y se guardan solo en este navegador.</p>
    <details class="how">
      <summary>Cómo se calcula (pesos y dólares)</summary>
      <p><b>Invertido (a costo):</b> lo que pagaste por cada posición abierta, con comisiones. En pesos es el importe de tus compras; en dólares, cada compra convertida con su propio CCL (el cargado en la operación). <b>Valor actual:</b> cantidad × precio de hoy en pesos, y ese importe ÷ CCL de hoy en dólares (lo que obtendrías vendiendo hoy y pasando a dólares, sin comisión de venta). <b>Resultado y rendimiento</b> = valor − invertido, y ÷ invertido. Valor y resultado se calculan solo sobre las posiciones con precio, CCL de hoy y CCL de compra, y pesos y dólares usan <b>las mismas posiciones</b>, así se pueden comparar. Entre ambos rendimientos vale: (1 + rend. USD) = (1 + rend. ARS) × CCL de compra ÷ CCL de hoy.</p>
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
    <p v-if="filtering" class="filter-note">Filtro activo: {{ base.length }} de {{ typed.length }} posición(es). Los totales y los gráficos se calculan solo con lo filtrado. <button class="link-btn" @click="clearFilters">Limpiar filtros</button></p>

    <p v-if="!rows.length" class="empty">{{ filtering ? 'Ninguna posición coincide con la búsqueda.' : 'No hay posiciones abiertas con los filtros actuales.' }}<br /><button v-if="filtering" class="ghost" style="margin-top:10px" @click="clearFilters">Limpiar filtros</button></p>
    <template v-else>
      <p v-if="!cclValue" class="warn">Falta el dólar CCL de hoy: cargalo arriba o tocá «Actualizar cotizaciones». Sin él no se puede calcular el valor ni el rendimiento en dólares (el capital invertido y el valor en pesos sí se muestran).</p>
      <p v-if="D.noPrice.length" class="warn">Sin precio de hoy: {{ D.noPrice.join(', ') }}. Su capital cuenta como invertido, pero no entra en valor ni resultado hasta que cargues el precio a mano en la tabla.</p>
      <p v-if="D.noBuyCcl.length" class="warn">Sin CCL en alguna compra de: {{ D.noBuyCcl.join(', ') }}. Su costo en dólares no se puede calcular: figura solo en pesos y no entra en los totales en USD.</p>

      <div class="dual">
        <section class="cur-card ars">
          <h3>En pesos <small>ARS</small></h3>
          <dl>
            <div><dt>Invertido (a costo)</dt><dd class="num">{{ money(D.invested.ars, 'ARS') }}</dd><small class="s">{{ D.count }} posición(es)</small></div>
            <div><dt>Valor actual</dt><dd class="num">{{ D.valued.count ? money(D.valued.valueARS, 'ARS') : '—' }}</dd><small class="s">valuadas {{ D.valued.count }} de {{ D.count }} · {{ plainPct(D.valued.share) }} del capital</small></div>
            <div><dt>Resultado no realizado</dt><dd class="num" :class="tone(D.valued.pnlARS)">{{ D.valued.count ? signedMoney(D.valued.pnlARS, 'ARS') : '—' }}</dd><small class="s">sobre {{ D.valued.count ? money(D.valued.investedARS, 'ARS') : '—' }} invertidos</small></div>
            <div><dt>Rendimiento</dt><dd class="num" :class="tone(D.valued.pctARS)">{{ D.valued.count ? pct(D.valued.pctARS) : '—' }}</dd><small class="s">en pesos</small></div>
          </dl>
        </section>
        <section class="cur-card usd">
          <h3>En dólares <small>USD</small></h3>
          <dl>
            <div><dt>Invertido (a costo)</dt><dd class="num">{{ money(D.invested.usd, 'USD') }}</dd><small class="s">{{ D.invested.usdComplete ? `${D.count} posición(es)` : `${D.invested.usdCount} de ${D.count} con CCL de compra` }}</small></div>
            <div><dt>Valor actual</dt><dd class="num">{{ D.valued.count ? money(D.valued.valueUSD, 'USD') : '—' }}</dd><small class="s">al CCL de hoy {{ D.fx.ccl ? num(D.fx.ccl, 0) : '—' }}</small></div>
            <div><dt>Resultado no realizado</dt><dd class="num" :class="tone(D.valued.pnlUSD)">{{ D.valued.count ? signedMoney(D.valued.pnlUSD, 'USD') : '—' }}</dd><small class="s">sobre {{ D.valued.count ? money(D.valued.investedUSD, 'USD') : '—' }} invertidos</small></div>
            <div><dt>Rendimiento</dt><dd class="num" :class="tone(D.valued.pctUSD)">{{ D.valued.count ? pct(D.valued.pctUSD) : '—' }}</dd><small class="s">en dólares</small></div>
          </dl>
        </section>
      </div>

      <div class="fx-strip">
        <div><span>Dólar CCL promedio de tus compras</span><b class="num">{{ D.fx.cclBuy ? num(D.fx.cclBuy, 0) : '—' }}</b></div>
        <div><span>Dólar CCL de hoy</span><b class="num">{{ D.fx.ccl ? num(D.fx.ccl, 0) : '—' }}</b></div>
        <div><span>Movimiento del dólar</span><b class="num">{{ D.fx.move == null ? '—' : pct(D.fx.move, 1) }}</b></div>
        <p v-if="fxText">{{ fxText }}</p>
      </div>

      <div class="kpi-grid k4">
        <KpiCard label="Mejor / peor posición (USD)" :value="D.usd.best ? `${D.usd.best.ticker} ${pct(D.usd.best.pctUSD, 1)}` : '—'" :sub="D.usd.worst ? `Peor: ${D.usd.worst.ticker} ${pct(D.usd.worst.pctUSD, 1)}` : ''" :tone="D.usd.best ? tone(D.usd.best.pctUSD) : ''" help="Rendimiento en dólares más alto y más bajo entre las posiciones valuadas." />
        <KpiCard label="Mejor / peor posición (pesos)" :value="D.ars.best ? `${D.ars.best.ticker} ${pct(D.ars.best.pctARS, 1)}` : '—'" :sub="D.ars.worst ? `Peor: ${D.ars.worst.ticker} ${pct(D.ars.worst.pctARS, 1)}` : ''" :tone="D.ars.best ? tone(D.ars.best.pctARS) : ''" help="Rendimiento en pesos más alto y más bajo entre las posiciones con precio. Puede no coincidir con el de dólares porque cada compra tuvo un CCL distinto." />
        <KpiCard label="Antigüedad promedio" :value="D.avgDays != null ? num(D.avgDays, 0) + ' días' : '—'" help="Días desde que se abrió cada posición, ponderado por capital invertido." />
        <KpiCard label="Posiciones valuadas" :value="`${D.valued.count} de ${D.count}`" :sub="`${plainPct(D.valued.share)} del capital invertido`" help="Tienen precio de hoy, CCL de hoy y CCL en todas sus compras. Valor, resultado y rendimiento salen solo de estas." />
      </div>

      <Panel title="Cuánto se movió cada posición: pesos vs. dólares" note="Cada par de barras es la misma posición: azul = rendimiento en pesos, amarillo = rendimiento en dólares. La diferencia entre las dos es lo que se movió el dólar entre tu compra y hoy.">
        <ChartCanvas v-if="chartRows.length" :config="dualCfg" :height="chartHeight" />
        <p v-else class="empty">Cargá los precios de hoy para ver el rendimiento de cada posición.</p>
      </Panel>

      <div class="grid-2">
        <Panel title="Exposición por sector" note="Qué parte del valor actual está en cada sector (el porcentaje es el mismo en pesos y en dólares).">
          <ChartCanvas v-if="bySector.length" :config="sectorCfg" :height="expoH(bySector)" /><p v-else class="empty">Necesita precio y CCL de hoy.</p>
        </Panel>
        <Panel title="Exposición por cartera" note="Qué parte del valor actual está en cada cartera.">
          <ChartCanvas v-if="byPf.length" :config="pfCfg" :height="expoH(byPf)" /><p v-else class="empty">Necesita precio y CCL de hoy.</p>
        </Panel>
      </div>

      <Panel :title="`Posiciones abiertas (${rows.length})`" note="En cada celda, arriba pesos y abajo dólares. Tocá un encabezado para ordenar (en las columnas dobles, $ ordena por pesos y US$ por dólares). El precio de hoy se puede editar: lo que escribís tiene prioridad sobre el automático (punto amarillo; verde = automático).">
        <template #actions><button class="ghost" @click="exportCsv">Exportar CSV</button></template>
        <div class="table-wrap">
          <table class="dense sortable pos-table">
            <thead><tr>
              <th class="stk" @click="sortBy('ticker')">Activo{{ ind('ticker') }}</th>
              <th @click="sortBy('pf')">Cartera{{ ind('pf') }}</th>
              <th @click="sortBy('sector')">Sector{{ ind('sector') }}</th>
              <th class="r" @click="sortBy('qty')">Cantidad{{ ind('qty') }}</th>
              <th class="r" @click="sortBy('price')">Precio hoy ARS{{ ind('price') }}</th>
              <th v-for="c in PAIRS" :key="c.label" class="r pair-h" @click="sortBy(c.ars)">{{ c.label }}
                <span class="sorts" title="Ordenar por pesos o por dólares"><button type="button" :class="{ on: sortKey === c.ars }" @click.stop="sortBy(c.ars)">$</button><button type="button" :class="{ on: sortKey === c.usd }" @click.stop="sortBy(c.usd)">US$</button></span></th>
              <th class="r" @click="sortBy('cclBuy')">CCL compra{{ ind('cclBuy') }}</th>
              <th class="r" @click="sortBy('daysOpen')">Días{{ ind('daysOpen') }}</th>
              <th class="r" @click="sortBy('weight')">Peso{{ ind('weight') }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="r in sorted" :key="r.key">
                <td class="stk"><router-link :to="`/activos/${r.ticker}`">{{ r.ticker }}</router-link><small class="sub blk">{{ r.assetType === 'CEDEAR' ? 'CEDEAR' : 'Acción AR' }}</small></td>
                <td>{{ r.pf }}</td>
                <td>{{ r.sector }}</td>
                <td class="r num">{{ qty(r.qty) }}</td>
                <td class="r"><span class="px-cell"><i v-if="srcOf(r.ticker)" class="src-dot" :class="srcOf(r.ticker)" :title="srcOf(r.ticker) === 'manual' ? 'Cargado a mano' : 'Automático (data912)'" />
                  <input class="px-input" :class="srcOf(r.ticker)" type="number" step="any" min="0" inputmode="decimal" :aria-label="`Precio de hoy de ${r.ticker}`" :value="r.price ?? ''" placeholder="—" @change="P.setManualPrice(r.ticker, $event.target.value)" />
                  <button v-if="srcOf(r.ticker) === 'manual'" class="x-btn" title="Quitar el precio manual" aria-label="Quitar el precio manual" @click="P.setManualPrice(r.ticker, '')">×</button></span></td>
                <td class="r num pair"><span>{{ money(r.invested, 'ARS') }}</span><span>{{ r.investedUSD != null ? money(r.investedUSD, 'USD') : 'Sin CCL' }}</span></td>
                <td class="r num pair"><span>{{ money(r.valueARS, 'ARS') }}</span><span>{{ money(r.valueUSD, 'USD') }}</span></td>
                <td class="r num pair strong"><span :class="tone(r.pnlARS)">{{ signedMoney(r.pnlARS, 'ARS') }}</span><span :class="tone(r.pnlUSD)">{{ signedMoney(r.pnlUSD, 'USD') }}</span></td>
                <td class="r num pair strong"><span :class="tone(r.pctARS)">{{ pct(r.pctARS) }}</span><span :class="tone(r.pctUSD)">{{ pct(r.pctUSD) }}</span></td>
                <td class="r num">{{ r.cclBuy ? num(r.cclBuy, 0) : '—' }}</td>
                <td class="r num">{{ r.daysOpen ?? '—' }}</td>
                <td class="r num">{{ plainPct(r.weight) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="5" class="stk-note">Total invertido ({{ D.count }} posiciones)</td>
                <td class="r num pair"><span>{{ money(D.invested.ars, 'ARS') }}</span><span>{{ money(D.invested.usd, 'USD') }}</span></td><td colspan="3"></td>
                <td class="r num">{{ D.invested.cclBuy ? num(D.invested.cclBuy, 0) : '—' }}</td><td colspan="2"></td>
              </tr>
              <tr>
                <td colspan="5" class="stk-note">Total valuado ({{ D.valued.count }} de {{ D.count }} · {{ plainPct(D.valued.share) }} del capital)</td>
                <td class="r num pair"><span>{{ D.valued.count ? money(D.valued.investedARS, 'ARS') : '—' }}</span><span>{{ D.valued.count ? money(D.valued.investedUSD, 'USD') : '—' }}</span></td>
                <td class="r num pair"><span>{{ D.valued.count ? money(D.valued.valueARS, 'ARS') : '—' }}</span><span>{{ D.valued.count ? money(D.valued.valueUSD, 'USD') : '—' }}</span></td>
                <td class="r num pair"><span :class="tone(D.valued.pnlARS)">{{ D.valued.count ? signedMoney(D.valued.pnlARS, 'ARS') : '—' }}</span><span :class="tone(D.valued.pnlUSD)">{{ D.valued.count ? signedMoney(D.valued.pnlUSD, 'USD') : '—' }}</span></td>
                <td class="r num pair"><span :class="tone(D.valued.pctARS)">{{ D.valued.count ? pct(D.valued.pctARS) : '—' }}</span><span :class="tone(D.valued.pctUSD)">{{ D.valued.count ? pct(D.valued.pctUSD) : '—' }}</span></td>
                <td class="r num">{{ D.fx.cclBuy ? num(D.fx.cclBuy, 0) : '—' }}</td><td colspan="2"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Panel>
    </template>
  </div>
</template>
