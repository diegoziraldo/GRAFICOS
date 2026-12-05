<script setup>
import { ref, computed, onMounted } from 'vue'
import { useDesk } from '../composables/useDesk.js'
import { runChecks } from '../domain/quality.js'
import { iso } from '../domain/periods.js'
import { date } from '../domain/format.js'
import Panel from '../components/Panel.vue'
import DataGrid from '../components/DataGrid.vue'

const { trades, cauciones, portfolios, portfolioName, extras, extrasLoading, loadExtras, source, ledger } = useDesk()
const today = iso(new Date())
const tab = ref('trades')
onMounted(() => loadExtras())

const ex = (k) => extras.value?.[k] ?? []
const DS = computed(() => {
  const pf = (id) => (id == null ? null : portfolioName(id))
  const tr = trades.value
  return [
    { id: 'trades', label: 'Operaciones', csv: 'operaciones', rows: tr.map((t) => ({ id: t.id, date: t.date, ticker: t.ticker, assetType: t.assetType, operation: t.operation, quantity: t.quantity, price: t.price, fee: t.fee, ccl: t.ccl, portfolio: pf(t.portfolioId), sector: t.sector, notes: t.notes })),
      hint: tr.length ? `${date(tr[0].date)} → ${date(tr[tr.length - 1].date)}` : '' },
    { id: 'cauciones', label: 'Cauciones', csv: 'cauciones', rows: cauciones.value.map(({ id, startDate, endDate, termDays, amount, currency, tna, broker, feeType, feeValue, status, grossInterest, brokerFee, netGain, netTNA, totalToReceive, notes }) => ({ id, startDate, endDate, termDays, amount, currency, tna, broker, feeType, feeValue, status, grossInterest, brokerFee, netGain, netTNA, totalToReceive, notes })),
      hint: `${cauciones.value.filter((c) => c.status === 'ACTIVA').length} activas` },
    { id: 'portfolios', label: 'Carteras', csv: 'carteras', rows: portfolios.value.map((p) => ({ id: p.id, name: p.name, notes: p.notes, createdAt: p.createdAt, updatedAt: p.updatedAt })), hint: '' },
    { id: 'positions', label: 'Posiciones registradas', csv: 'posiciones_registradas', rows: ex('positions').map((p) => ({ ...p, portfolio: pf(p.portfolioId) })), hint: 'cargadas en cada cartera', err: 'positions' },
    { id: 'alerts', label: 'Alertas', csv: 'alertas', rows: ex('alerts'), hint: `${ex('alerts').filter((a) => !a.triggered).length} sin disparar`, err: 'alerts' },
    { id: 'watchlist', label: 'Watchlist', csv: 'watchlist', rows: ex('watchlist'), hint: ex('watchlist').slice(0, 4).map((w) => w.symbol).join(', '), err: 'watchlist' },
    { id: 'checklistTickers', label: 'Checklist · tickers', csv: 'checklist_tickers', rows: ex('checklistTickers'), hint: '', err: 'checklist' },
    { id: 'checklistIndicators', label: 'Checklist · indicadores', csv: 'checklist_indicadores', rows: ex('checklistIndicators'), hint: '', err: 'checklist' },
    { id: 'journal', label: 'Bitácora (trade_journal)', csv: 'bitacora', rows: ex('journal'), hint: '', err: 'journal' },
  ]
})
const current = computed(() => DS.value.find((d) => d.id === tab.value) || DS.value[0])
const errFor = (d) => (d.err ? extras.value?.errors?.[d.err] : '')
const pending = (d) => d.err && !extras.value && extrasLoading.value
const fileMode = computed(() => source.value === 'file')

const checks = computed(() => runChecks({ trades: trades.value, cauciones: cauciones.value, positions: extras.value ? ex('positions') : null, ledger: ledger.value, portfolioName, today }))
const warn = computed(() => checks.value.filter((c) => c.level === 'warn').length)
const info = computed(() => checks.value.filter((c) => c.level === 'info').length)
const ICON = { warn: '⚠', info: 'ℹ', ok: '✓' }
</script>

<template>
  <div>
    <p class="note pad">Acá ves el contenido de tu base tal cual está, y qué conviene revisar en los datos. <b>Solo lectura</b>: nada de lo que hagas en esta pantalla modifica la base. Muestra todo: no aplica los filtros de período, cartera ni instrumento de la barra superior.</p>

    <h3 class="sec">Resumen de la base</h3>
    <div class="ds-cards">
      <button v-for="d in DS" :key="d.id" class="ds-card" :class="{ on: tab === d.id }" @click="tab = d.id">
        <span class="ds-n num">{{ pending(d) ? '…' : d.rows.length }}</span><span class="ds-l">{{ d.label }}</span><small v-if="d.hint">{{ d.hint }}</small>
        <small v-if="errFor(d)" class="loss">No se pudo leer</small>
      </button>
    </div>

    <Panel title="Calidad de datos" :note="`${warn} para revisar · ${info} para tener en cuenta. No se corrige nada: son avisos sobre lo que hay cargado.`">
      <p v-if="extrasLoading && !extras" class="empty">Leyendo el resto de las tablas…</p>
      <ul class="checks">
        <li v-for="c in checks" :key="c.id" :class="c.level">
          <details v-if="c.items.length">
            <summary><span class="ck-i">{{ ICON[c.level] }}</span><b>{{ c.title }}</b><span class="ck-d">{{ c.detail }}</span></summary>
            <ul class="ck-items"><li v-for="(it, i) in c.items" :key="i">{{ it }}</li><li v-if="c.more" class="sub">…y {{ c.more }} más</li></ul>
          </details>
          <div v-else class="ck-row"><span class="ck-i">{{ ICON[c.level] }}</span><b>{{ c.title }}</b><span class="ck-d">{{ c.detail }}</span></div>
        </li>
      </ul>
    </Panel>

    <Panel :title="`Explorador · ${current.label}`">
      <template #actions>
        <select v-model="tab" aria-label="Tabla"><option v-for="d in DS" :key="d.id" :value="d.id">{{ d.label }} ({{ pending(d) ? '…' : d.rows.length }})</option></select>
      </template>
      <p v-if="errFor(current)" class="warn">No se pudo leer esta tabla: {{ errFor(current) }}</p>
      <p v-if="fileMode && current.err && !current.rows.length" class="note">Estás viendo archivos importados: esta tabla solo aparece si importás su CSV (por ejemplo <code>{{ current.csv }}.csv</code> del backup).</p>
      <DataGrid :key="current.id" :rows="current.rows" :name="current.csv" :empty="pending(current) ? 'Cargando…' : 'Esta tabla no tiene registros.'" />
    </Panel>
  </div>
</template>
