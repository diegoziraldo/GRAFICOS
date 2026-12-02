<script setup>
import { ref } from 'vue'
import { useDesk } from '../composables/useDesk.js'
import { importFiles } from '../domain/importer.js'
import sample from '../assets/sample-trades.csv?raw'
import { iso } from '../domain/periods.js'

// Cauciones de muestra (CSV embebido: no depende de ningún archivo extra).
const sampleCau = `id,start_date,term_days,amount,currency,tna,broker,fee_type,fee_value,status,notes
1,2025-01-06,2,336995,ARS,22.5,Balanz,PERCENT,10,FINALIZADA,
2,2025-01-15,2,430507,ARS,27.7,IOL,FIXED,26.33,FINALIZADA,
3,2025-01-23,3,234371,ARS,26.6,IOL,FIXED,14.56,FINALIZADA,
4,2025-02-02,1,200808,ARS,24.6,Balanz,PERCENT,10,FINALIZADA,
5,2025-02-10,2,437246,ARS,24.8,IOL,FIXED,26.73,FINALIZADA,
6,2025-02-19,1,265865,ARS,28.9,Balanz,PERCENT,10,FINALIZADA,
7,2025-02-25,1,682190,ARS,28.3,IOL,FIXED,41.43,FINALIZADA,
8,2025-03-07,14,342309,ARS,32.8,IOL,FIXED,21.04,FINALIZADA,
9,2025-03-16,7,719559,ARS,25.4,IOL,FIXED,43.67,FINALIZADA,
10,2025-03-24,14,589067,ARS,34.0,Balanz,PERCENT,10,FINALIZADA,
11,2025-04-01,1,519311,ARS,22.3,Balanz,PERCENT,10,FINALIZADA,
12,2025-04-10,1,674531,ARS,22.0,Balanz,PERCENT,10,FINALIZADA,
13,2025-04-19,2,557527,ARS,28.1,Balanz,PERCENT,10,FINALIZADA,
14,2025-04-26,14,748837,ARS,27.1,Balanz,PERCENT,10,FINALIZADA,
15,2025-05-05,1,178740,ARS,22.6,Balanz,PERCENT,10,FINALIZADA,
16,2025-05-12,1,480554,ARS,26.5,IOL,FIXED,29.33,FINALIZADA,
17,2025-05-20,1,254727,ARS,28.9,IOL,FIXED,15.78,FINALIZADA,
18,2025-05-31,1,737719,ARS,33.9,Balanz,PERCENT,10,FINALIZADA,
19,2025-06-07,1,666701,ARS,29.8,IOL,FIXED,40.50,FINALIZADA,
20,2025-06-15,2,303970,ARS,33.5,IOL,FIXED,18.74,FINALIZADA,
21,2025-06-25,1,245602,ARS,33.5,Balanz,PERCENT,10,FINALIZADA,
22,2025-07-02,7,368155,ARS,32.5,IOL,FIXED,22.59,FINALIZADA,
23,2025-07-11,1,210253,ARS,31.6,Balanz,PERCENT,10,FINALIZADA,
24,2025-07-18,7,354160,ARS,32.3,IOL,FIXED,21.75,FINALIZADA,
25,2025-07-26,1,169797,ARS,28.7,IOL,FIXED,10.69,FINALIZADA,
26,2025-08-06,1,533411,ARS,33.9,IOL,FIXED,32.50,FINALIZADA,
27,2025-08-14,1,542211,ARS,27.9,IOL,FIXED,33.03,FINALIZADA,
28,2025-08-21,2,523718,ARS,27.5,IOL,FIXED,31.92,FINALIZADA,
29,2025-08-30,2,220565,ARS,29.6,Balanz,PERCENT,10,FINALIZADA,
30,2025-09-08,2,278331,ARS,31.3,IOL,FIXED,17.20,FINALIZADA,
31,2025-09-15,3,381803,ARS,24.4,IOL,FIXED,23.41,FINALIZADA,
32,2025-09-26,1,248275,ARS,32.1,Balanz,PERCENT,10,FINALIZADA,
33,2025-10-03,1,319474,ARS,24.8,IOL,FIXED,19.67,FINALIZADA,
34,2025-10-12,3,487339,ARS,27.1,IOL,FIXED,29.74,FINALIZADA,
35,2025-05-06,7,4000,USD,3.2,Balanz,PERCENT,10,FINALIZADA,
36,2025-06-25,14,5200,USD,2.9,Balanz,PERCENT,10,FINALIZADA,
37,2025-10-01,5,300000,ARS,26.0,IOL,FIXED,15,ACTIVA,Sin marcar como finalizada
`

const { useImported } = useDesk()
const input = ref(null)
const msg = ref('')

async function onFile(e) {
  const list = [...(e.target.files || [])]
  e.target.value = ''
  if (!list.length) return
  try {
    const files = await Promise.all(list.map(async (f) => ({ name: f.name, text: await f.text() })))
    useImported(importFiles(files), files.map((f) => f.name).join(' + ')); msg.value = ''
  }
  catch (err) { msg.value = err.message }
}
function loadSample() {
  // Una caución activa que arranca hoy, para que se vea el "próximo vencimiento".
  const live = `\n99,${iso(new Date())},7,500000,ARS,24.5,IOL,FIXED,22,ACTIVA,`
  useImported(importFiles([{ name: 'sample-trades.csv', text: sample }, { name: 'sample-cauciones.csv', text: sampleCau + live }]), 'datos de muestra'); msg.value = ''
}
</script>
<template>
  <div class="import-menu">
    <button class="ghost" @click="input.click()">Importar archivo</button>
    <button class="ghost" @click="loadSample">Datos de muestra</button>
    <input ref="input" type="file" accept=".csv,.json,.txt" multiple hidden @change="onFile" />
    <p v-if="msg" class="warn">{{ msg }}</p>
  </div>
</template>
