<script setup>
import { ref, computed, watch } from 'vue'
import { hidden } from '../composables/usePrivacy.js'
import { MASK, date as fmtDate } from '../domain/format.js'
import { downloadCsv } from '../domain/csv.js'

const props = defineProps({ rows: { type: Array, default: () => [] }, columns: { type: Array, default: null }, name: { type: String, default: 'datos' }, empty: { type: String, default: 'Sin datos.' } })

const LABELS = { id: 'ID', date: 'Fecha', ticker: 'Activo', symbol: 'Símbolo', assetType: 'Instrumento', operation: 'Operación', quantity: 'Cantidad', price: 'Precio', fee: 'Comisión', ccl: 'CCL',
  sector: 'Sector', portfolio: 'Cartera', portfolioId: 'ID cartera', notes: 'Notas', name: 'Nombre', createdAt: 'Creado', updatedAt: 'Actualizado', avgPrice: 'Precio promedio', invested: 'Invertido',
  underlyingTicker: 'Subyacente', ratio: 'Ratio', targetWeight: 'Peso objetivo %', manualPrice: 'Precio manual', triggered: 'Disparada', type: 'Tipo', position: 'Orden', text: 'Indicador',
  weight: 'Peso', checked: 'Marcado', expanded: 'Expandido', startDate: 'Inicio', endDate: 'Vence', termDays: 'Plazo (días)', amount: 'Monto', currency: 'Moneda', tna: 'TNA %', broker: 'Broker',
  feeType: 'Tipo de comisión', feeValue: 'Valor comisión', status: 'Estado', grossInterest: 'Interés bruto', brokerFee: 'Comisión broker', netGain: 'Ganancia neta', netTNA: 'TNA neta %',
  totalToReceive: 'Total a cobrar', indicatorsCount: 'Indicadores', indicatorsChecked: 'Marcados', tickerId: 'ID ticker', followedPlan: 'Siguió el plan', entryDate: 'Fecha entrada', exitDate: 'Fecha salida' }
const labelOf = (k) => LABELS[k] ?? k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
const BOOL = /^(triggered|checked|expanded|followedPlan)$/
const SENSITIVE = /(price|amount|invested|avg|fee|result|cost|total|size|quantity|gain|interest|monto)/i
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)

const cols = computed(() => {
  if (props.columns) return props.columns
  const keys = []
  for (const r of props.rows.slice(0, 300)) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k)
  return keys.map((key) => {
    const v = props.rows.map((r) => r[key]).find((x) => x != null)
    return { key, label: labelOf(key), type: BOOL.test(key) ? 'bool' : typeof v === 'number' ? 'num' : isDate(v) ? 'date' : 'text', sensitive: SENSITIVE.test(key) }
  })
})

const q = ref(''), sortKey = ref(null), dir = ref(1), page = ref(1), size = ref(25)
const off = ref(new Set()) // columnas ocultas
const visible = computed(() => cols.value.filter((c) => !off.value.has(c.key)))
const toggleCol = (k) => { const s = new Set(off.value); s.has(k) ? s.delete(k) : s.add(k); off.value = s }
watch(() => props.rows, () => { page.value = 1 })
watch([q, size], () => { page.value = 1 })

const txt = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
const filtered = computed(() => {
  const t = q.value.trim().toLowerCase()
  let r = t ? props.rows.filter((row) => Object.values(row).some((v) => txt(v).toLowerCase().includes(t))) : props.rows
  if (sortKey.value) {
    const k = sortKey.value
    r = [...r].sort((a, b) => {
      const x = a[k], y = b[k]
      if (x == null && y == null) return 0
      if (x == null) return 1
      if (y == null) return -1
      return (typeof x === 'number' && typeof y === 'number' ? x - y : txt(x).localeCompare(txt(y), 'es', { numeric: true })) * dir.value
    })
  }
  return r
})
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / size.value)))
const view = computed(() => filtered.value.slice((page.value - 1) * size.value, page.value * size.value))
const sortBy = (k) => { dir.value = sortKey.value === k ? -dir.value : 1; sortKey.value = k; page.value = 1 }

function fmt(c, v, row) {
  if (v == null || v === '') return '—'
  if (c.format) return c.format(v, row)
  if (c.type === 'bool') return v ? 'Sí' : 'No'
  if (c.type === 'num') return hidden.value && c.sensitive ? MASK : v.toLocaleString('es-AR', { maximumFractionDigits: 6 })
  if (c.type === 'date') { const s = String(v); return fmtDate(s.slice(0, 10)) + (s.length > 10 ? ' ' + s.slice(11, 16) : '') }
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}
const exportCsv = () => downloadCsv(`${props.name}.csv`, visible.value.map((c) => c.label), filtered.value.map((r) => visible.value.map((c) => r[c.key])))
</script>

<template>
  <div class="grid-box">
    <div class="grid-tools">
      <div class="search-box">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        <input v-model="q" type="search" placeholder="Buscar en todas las columnas" aria-label="Buscar en la tabla" autocomplete="off" @keydown.esc="q = ''" />
        <button v-if="q" class="x-btn clear" aria-label="Borrar búsqueda" @click="q = ''">×</button>
      </div>
      <details class="cols-menu">
        <summary class="ghost">Columnas ({{ visible.length }}/{{ cols.length }})</summary>
        <div class="cols-pop"><label v-for="c in cols" :key="c.key"><input type="checkbox" :checked="!off.has(c.key)" @change="toggleCol(c.key)" /> {{ c.label }}</label></div>
      </details>
      <select v-model.number="size" aria-label="Filas por página"><option :value="25">25 por página</option><option :value="50">50 por página</option><option :value="100">100 por página</option></select>
      <button class="ghost" :disabled="!filtered.length" @click="exportCsv">Exportar CSV</button>
    </div>
    <p v-if="!rows.length" class="empty">{{ empty }}</p>
    <template v-else>
      <p class="grid-count">{{ filtered.length === rows.length ? `${rows.length} registro(s)` : `${filtered.length} de ${rows.length} registro(s)` }}</p>
      <div class="table-wrap" v-if="filtered.length">
        <table class="dense sortable">
          <thead><tr><th v-for="c in visible" :key="c.key" :class="{ r: c.type === 'num' }" @click="sortBy(c.key)">{{ c.label }}<i v-if="sortKey === c.key">{{ dir > 0 ? ' ▲' : ' ▼' }}</i></th></tr></thead>
          <tbody><tr v-for="(r, i) in view" :key="i"><td v-for="c in visible" :key="c.key" :class="[{ r: c.type === 'num' }, c.type === 'num' ? 'num' : '', c.type === 'text' && fmt(c, r[c.key], r).length > 60 ? 'long' : '']" :title="c.type === 'text' ? txt(r[c.key]) : ''">{{ fmt(c, r[c.key]) }}</td></tr></tbody>
        </table>
      </div>
      <p v-else class="empty">Ningún registro coincide con la búsqueda.</p>
      <div class="pager" v-if="filtered.length > size">
        <button class="ghost" :disabled="page <= 1" @click="page--">Anterior</button><span>Página {{ page }} de {{ pages }}</span><button class="ghost" :disabled="page >= pages" @click="page++">Siguiente</button>
      </div>
    </template>
  </div>
</template>
