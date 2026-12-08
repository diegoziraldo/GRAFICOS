<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { useDesk } from './composables/useDesk.js'
import FilterBar from './components/FilterBar.vue'
import StateBox from './components/StateBox.vue'
import Icon from './components/Icon.vue'
import ImportMenu from './components/ImportMenu.vue'

const { load, trades, cauciones, extras, loading, source, sourceLabel, portfoliosError, portfolioOptions, unassigned } = useDesk()
const route = useRoute()
const moreOpen = ref(false)
const closeMore = (e) => { if (moreOpen.value && !e.target.closest('.more-wrap')) moreOpen.value = false }
onMounted(() => { load(); document.addEventListener('click', closeMore) })
onBeforeUnmount(() => document.removeEventListener('click', closeMore))
watch(() => route.path, () => { moreOpen.value = false })
// [ruta, nombre, icono, etiqueta corta, principal]. En el celular, las no principales van detrás de «Más».
const NAV = [['/', 'Panel general', 'home', 'Panel', true], ['/posiciones', 'Posiciones abiertas', 'wallet', 'Posic.', true], ['/operaciones', 'Operaciones', 'swap', 'Ops.', true],
  ['/activos', 'Activos', 'bars', 'Activos', true], ['/cauciones', 'Cauciones', 'coin', 'Cauc.', true], ['/capital', 'Evolución del capital', 'trend', 'Capital'], ['/seguimiento', 'Alertas y watchlist', 'bell', 'Alertas'], ['/datos', 'Datos de la base', 'db', 'Datos'],
  ['/estadisticas', 'Estadísticas', 'pie', 'Métricas'], ['/calendario', 'Calendario', 'cal', 'Calend.'], ['/comparar', 'Comparar períodos', 'cmp', 'Comparar']]
const primary = NAV.filter((n) => n[4]), secondary = NAV.filter((n) => !n[4])
const secondaryActive = computed(() => secondary.some((n) => route.path === n[0]))
const hasExtras = computed(() => !!extras.value && Object.entries(extras.value).some(([k, v]) => k !== 'errors' && v.length))
</script>

<template>
  <div class="shell">
    <aside class="side" :class="{ 'more-open': moreOpen }">
      <div class="brand"><span class="logo"><Icon name="mark" /></span><span class="brand-text">Trading Performance Desk<small>Analizá · Evaluá · Mejorá</small></span></div>
      <nav>
        <router-link v-for="n in primary" :key="n[0]" :to="n[0]" exact-active-class="active" :title="n[1]"><Icon :name="n[2]" /><span class="nl nl-full">{{ n[1] }}</span><span class="nl nl-short">{{ n[3] }}</span></router-link>
        <div class="more-wrap">
          <button class="more-btn" :class="{ active: secondaryActive || moreOpen }" :aria-expanded="moreOpen" aria-label="Más secciones" @click="moreOpen = !moreOpen"><Icon name="more" /><span>Más</span></button>
          <div class="more-pop">
            <router-link v-for="n in secondary" :key="n[0]" :to="n[0]" exact-active-class="active" :title="n[1]"><Icon :name="n[2]" /><span class="nl nl-full">{{ n[1] }}</span><span class="nl nl-short">{{ n[3] }}</span></router-link>
          </div>
        </div>
      </nav>
      <div class="side-import"><ImportMenu /></div>
      <p class="side-foot">{{ loading ? '' : trades.length + ' operaciones cargadas' }}</p>
    </aside>
    <div class="main">
      <FilterBar />
      <main>
        <p v-if="source === 'file'" class="banner"><span>Mostrando datos importados de <b>{{ sourceLabel }}</b>. Viven solo en este navegador; no se guardan en tu base.</span> <button class="ghost" @click="load">Volver a mi base</button></p>
        <p v-if="portfoliosError" class="warn">No se pudieron cargar las carteras ({{ portfoliosError }}). Se muestran solo las que figuran en las operaciones.</p>
        <p v-else-if="!loading && trades.length && portfolioOptions.length && unassigned === trades.length" class="warn">Tenés {{ portfolioOptions.length }} cartera(s), pero ninguna operación está asignada a una. El filtro por cartera solo separa operaciones que tengan cartera asignada en tu bitácora de trades.</p>
        <StateBox>
          <p v-if="!trades.length && !cauciones.length && !hasExtras && route.path !== '/datos'" class="empty big">Todavía no hay operaciones en la base. Cargalas desde tu bitácora de trades, o importá un archivo para probar.</p>
          <router-view v-else />
        </StateBox>
      </main>
    </div>
  </div>
</template>
