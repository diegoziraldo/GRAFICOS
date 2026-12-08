<script setup>
import { ref, computed } from 'vue'
import { useDesk } from '../composables/useDesk.js'
import { capitalPoints, capitalStats, flowsByPeriod } from '../domain/capital.js'
import { sectorMapFromTrades } from '../domain/positions.js'
import { iso, inRange } from '../domain/periods.js'
import { money, signedMoney, pct, date, num, tone } from '../domain/format.js'
import { C, baseOptions } from '../components/chartTheme.js'
import KpiCard from '../components/KpiCard.vue'
import Panel from '../components/Panel.vue'
import ChartCanvas from '../components/ChartCanvas.vue'

const { ledger, trades, filters, range, currencies, portfolioName } = useDesk()
const today = iso(new Date())
const mode = ref('total'), group = ref('month')
const GROUPS = [['week', 'Sem.'], ['month', 'Mes'], ['quarter', 'Trim.'], ['year', 'Año']]
const PALETTE = ['#4d83ff', '#35e0a0', '#f0b429', '#c792ea', '#5ad1e6', '#ff9f68', '#9be15d', '#ff7189', '#8ea0c0']

const passes = (e) => (filters.portfolio === 'all' || String(e[0] ?? 'none') === filters.portfolio) && (filters.assetType === 'all' || e[2] === filters.assetType)
const sectorMap = computed(() => sectorMapFromTrades(trades.value))
const keyFn = computed(() => (mode.value === 'pf' ? (e) => portfolioName(e[0]) : mode.value === 'sector' ? (e) => sectorMap.value.get(e[1]) ?? 'Sin sector' : null))
const points = computed(() => capitalPoints(ledger.value.timeline, { passes, keyFn: keyFn.value, from: range.value.from, to: range.value.to, today }))
const scoped = computed(() => trades.value.filter((t) => (filters.portfolio === 'all' || String(t.portfolioId ?? 'none') === filters.portfolio) && (filters.assetType === 'all' || t.assetType === filters.assetType) && inRange(t.date, range.value)))

const ms = (d) => Date.parse(d)
const fmtTick = (v) => new Date(v).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: '2-digit' })
const area = (ctx) => { const a = ctx.chart.chartArea; if (!a) return 'transparent'; const g = ctx.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom); g.addColorStop(0, 'rgba(77,131,255,.35)'); g.addColorStop(1, 'rgba(77,131,255,0)'); return g }

const blocks = computed(() => currencies.value.map((cur) => {
  const pts = points.value, stats = capitalStats(pts, cur), val = (g) => (cur === 'USD' ? g.usd : g.ars)
  let datasets = [], stacked = false
  if (pts.length && !keyFn.value) {
    datasets = [{ label: 'Capital en posiciones (a costo)', data: pts.map((p) => ({ x: ms(p.date), y: val(p) })), borderColor: C.accent, backgroundColor: area, fill: 'origin', stepped: 'after', pointRadius: 0, borderWidth: 2 }]
  } else if (pts.length) {
    stacked = true
    const keys = [...new Set(pts.flatMap((p) => [...p.groups.keys()]))]
    const last = pts[pts.length - 1].groups, rank = (k) => val(last.get(k) ?? { ars: 0, usd: 0 })
    keys.sort((a, b) => rank(b) - rank(a) || a.localeCompare(b))
    datasets = keys.map((k, i) => ({ label: k, data: pts.map((p) => ({ x: ms(p.date), y: val(p.groups.get(k) ?? { ars: 0, usd: 0 }) })), borderColor: PALETTE[i % PALETTE.length], backgroundColor: PALETTE[i % PALETTE.length] + 'b3', fill: true, stepped: 'after', pointRadius: 0, borderWidth: 1 }))
  }
  const o = baseOptions(cur)
  o.interaction = { mode: 'index', intersect: false }
  if (pts.length) o.scales.x = { type: 'linear', min: ms(pts[0].date), max: ms(pts[pts.length - 1].date), grid: { display: false }, ticks: { maxTicksLimit: 7, maxRotation: 0, callback: fmtTick } }
  if (stacked) { o.scales.y.stacked = true; o.plugins.legend = { display: true, labels: { usePointStyle: true, boxWidth: 8 } } }
  o.plugins.tooltip.callbacks = {
    title: (it) => date(new Date(it[0].parsed.x).toISOString().slice(0, 10)),
    label: (c) => ` ${c.dataset.label}: ${money(c.parsed.y, cur)}`,
    afterBody: (it) => (stacked ? [`Total: ${money(it.reduce((a, x) => a + x.parsed.y, 0), cur)}`] : []),
  }
  const fl = flowsByPeriod(scoped.value, cur, group.value)
  const fo = baseOptions(cur)
  fo.plugins.legend = { display: true, labels: { usePointStyle: true, boxWidth: 8 } }
  fo.plugins.tooltip.callbacks = { label: (c) => ` ${c.dataset.label}: ${money(Math.abs(c.parsed.y), cur)}` }
  const flowCfg = { type: 'bar', data: { labels: fl.rows.map((r) => r.key), datasets: [{ label: 'Compras', data: fl.rows.map((r) => r.buys), backgroundColor: C.accent, borderRadius: 2 }, { label: 'Ventas', data: fl.rows.map((r) => -r.sells), backgroundColor: C.warn, borderRadius: 2 }] }, options: fo }
  return { cur, stats, fl, flowCfg, cfg: { type: 'line', data: { datasets }, options: o } }
}))
const MODES = [['total', 'Total'], ['pf', 'Por cartera'], ['sector', 'Por sector']]
</script>

<template>
  <div>
    <p class="note pad">Evolución del <b>capital en posiciones abiertas, a costo</b>: lo que pagaste (con comisiones) por lo que sigue en cartera en cada fecha. No incluye ganancias ni pérdidas no realizadas, y no es lo mismo que el flujo de caja ni que tu patrimonio. El período, la cartera y el instrumento de la barra superior se aplican; el capital del primer día del período es el que ya tenías.</p>
    <div class="pos-controls"><div class="seg" role="group" aria-label="Desglose"><button v-for="m in MODES" :key="m[0]" :class="{ on: mode === m[0] }" @click="mode = m[0]">{{ m[1] }}</button></div></div>

    <template v-for="b in blocks" :key="b.cur">
      <h2 class="cur-title">Capital en {{ b.cur }}<small>{{ b.cur === 'USD' ? 'Cada compra convertida con el CCL cargado en la operación' : 'Importes originales en pesos' }}</small></h2>
      <p v-if="!b.stats" class="empty">No hay posiciones abiertas en el período seleccionado.</p>
      <template v-else>
        <p v-if="b.cur === 'USD' && b.stats.usdMissing" class="warn">Hay momentos con {{ b.stats.usdMissing }} posición(es) sin CCL de compra: no entran en el capital en USD, que queda incompleto en esas fechas.</p>
        <div class="kpi-grid k4">
          <KpiCard label="Capital al final del período" :value="money(b.stats.end, b.cur)" :sub="`${b.stats.positions} posición(es) abierta(s) · ${date(b.stats.endDate)}`" help="Costo de lo que sigue en cartera a la última fecha del período (o hoy)." />
          <KpiCard label="Variación en el período" :value="signedMoney(b.stats.change, b.cur)" :tone="tone(b.stats.change)" :sub="b.stats.changePct == null ? 'Sin capital al inicio' : pct(b.stats.changePct) + ' vs. el inicio'" :help="`Capital final − capital al ${date(b.stats.startDate)}. Mezcla compras, ventas y comisiones: no es ganancia.`" />
          <KpiCard label="Máximo del período" :value="money(b.stats.peak, b.cur)" :sub="date(b.stats.peakDate)" help="Mayor capital a costo que tuviste en cartera durante el período." />
          <KpiCard label="Promedio del período" :value="money(b.stats.avg, b.cur)" sub="ponderado por días" help="Capital a costo promedio, dándole a cada nivel el peso de los días que estuvo vigente." />
        </div>
        <Panel title="Capital en posiciones abiertas a lo largo del tiempo" :note="mode === 'total' ? 'La línea sube cuando comprás y baja cuando vendés; cambia solo en los días con operaciones.' : 'Áreas apiladas: la suma de todas es el capital total.'">
          <ChartCanvas :config="b.cfg" :height="320" />
        </Panel>
        <Panel title="Compras y ventas por período" note="Importes brutos de las operaciones (sin comisión). Las compras suben el capital en cartera y las ventas lo bajan, aunque se vendan con ganancia.">
          <template #actions><button v-for="g in GROUPS" :key="g[0]" class="chip" :class="{ on: group === g[0] }" @click="group = g[0]">{{ g[1] }}</button></template>
          <div class="kpi-grid k4 inner">
            <KpiCard label="Compras del período" :value="money(b.fl.buys, b.cur)" />
            <KpiCard label="Ventas del período" :value="money(b.fl.sells, b.cur)" />
            <KpiCard label="Compras − ventas" :value="signedMoney(b.fl.buys - b.fl.sells, b.cur)" :tone="tone(b.fl.buys - b.fl.sells)" help="Cuánto capital sumaste (positivo) o retiraste (negativo) de posiciones, a precio de operación." />
          </div>
          <p v-if="b.cur === 'USD' && b.fl.skipped" class="warn">{{ b.fl.skipped }} operación(es) sin CCL no entran en los importes en USD.</p>
          <ChartCanvas v-if="b.fl.rows.length" :config="b.flowCfg" :height="260" /><p v-else class="empty">No hay operaciones en el período.</p>
        </Panel>
      </template>
    </template>
  </div>
</template>
