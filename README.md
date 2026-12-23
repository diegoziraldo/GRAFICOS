# Trading Performance Desk — proyecto completo para Cloudflare Pages

Un solo proyecto con todo lo necesario:

- **Frontend** Vue 3 + Vite (`src/`).
- **Backend** Hono (`worker/index.js` para Workers, `functions/api/[[route]].js` para Pages): API de **solo lectura** (`GET /api/trades`, `/api/portfolios`, `/api/portfolios/:id/positions`, `/api/cauciones`, `/api/cauciones/summary`, `/api/alerts`, `/api/watchlist/us`, `/api/checklist`, `/api/journal`, `/api/health`). Usa tus archivos `functions/_lib/` (`trades`, `portfolios`, `cauciones`, `alerts`, `watchlist`, `checklist`, `journal`) sin cambios; solo se exponen sus funciones de lectura. No se expone `/api/db-check` (en tu backend original escribe una fila), sobre tu base **D1 existente**.
- **No toca la base**: no hay rutas para crear, editar ni borrar. No hace falta correr migraciones (tu D1 ya tiene `ccl`, `sector` y `portfolio_id`).

> Es un proyecto **nuevo** de Pages: no reemplaza tu bitácora actual (`trader-page`). Los dos pueden compartir la misma base D1.

## ⚠️ Privacidad
Los GET no piden login: cualquiera que conozca la URL puede ver tus operaciones. Protegé el sitio con **Cloudflare Access** (gratis): Zero Trust → Access → Applications → Add → Self-hosted → dominio `tu-proyecto.pages.dev` → política "Allow" solo para tu email.

## Publicar como Worker (el flujo "Connect to Git" con Deploy command)
Este proyecto trae `wrangler.jsonc` y `worker/index.js`, así que el comando por defecto `npx wrangler deploy` funciona sin cambios en el panel.

1. Abrí **`wrangler.jsonc`** y completá 3 datos:
   - `"name"`: tiene que ser **igual al nombre de tu Worker** en Cloudflare (se ve arriba en el panel del proyecto).
   - `"database_name"` y `"database_id"`: los ves en **Workers & Pages → D1 → tu base**. El `binding` debe quedar como `DB`.
2. Subí el proyecto a GitHub (en la raíz: `package.json`, `wrangler.jsonc`, `worker/`, `functions/`, `src/`).
3. Configuración de build en Cloudflare:
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
4. Al terminar el deploy, abrí `https://TU-WORKER.workers.dev/api/health` → debe decir `"db": true`.

Alternativa por consola: `npx wrangler login` y luego `npm run cf:deploy`.

### Si preferís Cloudflare *Pages*
Creá el proyecto desde "Looking to deploy Pages? Get started" (build `npm run build`, salida `dist`) y agregá el binding D1 `DB` en Settings → Bindings. En ese caso **borrá `wrangler.jsonc`** del repo. La API de Pages es `functions/api/[[route]].js`.

## Desarrollo local
- Contra tu sitio ya publicado: copiá `.env.example` a `.env`, poné `VITE_API_TARGET=https://TU-PROYECTO.pages.dev` y `npm run dev`.
- Sin conexión: botón **Importar archivo** (acepta `trades.csv` + `portfolios.csv` de tu backup juntos) o **Datos de muestra**.
- Tests de cálculo: `npm test`.

## Si algo falla
- *"devolvió una página web (HTML)"* → el binding o las Functions no están: revisá que exista la carpeta `functions/` en la raíz del repo y que `/api/health` responda JSON.
- `/api/health` dice `"db": false` → falta el binding `DB` (paso 5) o no hiciste el redeploy (paso 6).
- Selector de carteras con `(0)` → esas carteras no tienen operaciones asignadas en la tabla `trades` (`portfolio_id`).

## Cauciones
Pantalla **Cauciones** (y resumen en el Panel) sobre la tabla `cauciones` de tu D1. Fórmulas idénticas a `functions/_lib/cauciones.js`: interés bruto = monto × TNA × días/365; ganancia neta = bruto − comisión (fija o % del interés); TNA neta = neta/monto × 365/días.
- El período de la barra superior se aplica por **fecha de vencimiento** (cuando se cobra el interés). Cartera e instrumento no aplican.
- ARS y USD se muestran por separado: una caución no tiene tipo de cambio y no se convierte.
- *Cobrada* = estado Finalizada · *Proyectada* = estado Activa. Una activa con vencimiento pasado se marca "Vencida sin finalizar" y cuenta como proyectada.
- En el Panel, «Resultado total» suma el resultado de trading + intereses cobrados de cauciones, mostrando el desglose.
- Con el botón *Importar archivo* podés cargar `cauciones.csv` (del backup) junto con `trades.csv` y `portfolios.csv`.

## Posiciones abiertas (pesos y dólares)
Toda la pantalla muestra **las dos monedas lado a lado**: tarjetas En pesos / En dólares (invertido, valor actual, resultado no realizado y rendimiento), el **efecto del dólar** (CCL promedio de compra, CCL de hoy y su movimiento), un gráfico con el rendimiento de cada posición en pesos y en dólares, y una tabla donde cada celda muestra pesos arriba y dólares abajo.
- **Invertido** cuenta TODAS las posiciones abiertas (no necesita precio de hoy). **Valor, resultado y rendimiento** se calculan solo sobre las posiciones con precio, CCL de hoy y CCL de compra, y pesos y dólares usan *las mismas posiciones* para poder compararse. Relación exacta: (1 + rend. USD) = (1 + rend. ARS) × CCL de compra ÷ CCL de hoy.
Pantalla **Posiciones** (por defecto solo CEDEARs; también Acciones AR o Todos; por cartera o consolidado por activo). Muestra el **sector** de cada activo, la **exposición por sector y por cartera** (% del valor actual en USD) y exporta la tabla a CSV. La cartera se elige en la barra superior. Tiene **lupa** para buscar activos (uno o varios separados por coma, ej. `aapl, nvda`; la tecla `/` enfoca el buscador y `Esc` lo limpia) ; los totales, los gráficos y la tabla se recalculan con lo filtrado.
- **Costo en USD**: cada compra con su propio CCL (el cargado en la operación) más comisiones.
- **Valor en USD** = cantidad × precio de hoy en ARS ÷ CCL de hoy (lo que obtendrías vendiendo hoy y pasando a dólares, sin comisión de venta). Rendimiento = (valor − costo) ÷ costo.
- Tu base **no guarda cotizaciones**: los precios se piden desde el navegador a data912 (`/live/arg_cedears`, `/live/arg_stocks`, con demora) y el CCL a DolarAPI (con data912 `/live/ccl` de respaldo). Se guardan solo en el navegador (localStorage), nunca en la base. Cualquier precio o el CCL se puede cargar a mano y tiene prioridad sobre el automático.
- Si falta el precio, el CCL de hoy o el CCL de alguna compra, ese dato queda vacío y se avisa: no se estima. Los totales en USD incluyen solo posiciones completas.
- Validación: las cantidades y costos promedio que calcula la app desde `trades` coinciden con `portfolio_positions` (26 de 26 posiciones en el backup de prueba).

## Datos de la base (solo lectura)
Pantalla **Datos**: resumen con la cantidad de filas de cada tabla (operaciones, cauciones, carteras, posiciones registradas, alertas, watchlist, checklist, bitácora), **calidad de datos** y un **explorador** con búsqueda en todas las columnas, orden, selector de columnas, paginación y exportación a CSV. No aplica los filtros de la barra superior: muestra todo.
Chequeos de calidad (no corrigen nada, solo avisan): operaciones sin CCL / sin cartera / sin comisión / repetidas / con fecha futura, ventas sin posición suficiente, tipo de instrumento inconsistente (CEDEAR vs Acción AR), posiciones registradas vs. posiciones calculadas desde las operaciones, precios 4 veces o más alejados de la mediana del activo (posible error de tipeo) y cauciones vencidas sin finalizar.
Con el botón *Importar archivo* se pueden cargar también `portfolio_positions.csv`, `alerts.csv`, `watchlist_us.csv`, `checklist_tickers.csv` y `checklist_indicators.csv` del backup: el explorador y los chequeos funcionan igual.

## Evolución del capital (pantalla Capital)
Capital en posiciones abiertas **a costo** (lo que pagaste, con comisiones, por lo que sigue en cartera) a lo largo del tiempo, en ARS y/o USD, en total, por cartera o por sector. Sale del mismo motor de costo promedio que el resto (foto al cierre de cada día con operaciones). **No** es patrimonio: no incluye ganancias ni pérdidas no realizadas, y tampoco es el flujo de caja. Respeta período, cartera e instrumento de la barra superior (el capital del primer día del período es el que ya tenías). Incluye máximo, promedio ponderado por días y variación, y compras vs. ventas por período (importes brutos). En USD, una posición con alguna compra sin CCL no entra y se avisa.

## Alertas, watchlist y checklist (pantalla Seguimiento)
Cruza esas tres tablas con tus posiciones abiertas. Las alertas guardan un nivel en USD de la acción de EE. UU.; para compararlo se **estima** su precio como precio del CEDEAR (data912, con demora) ÷ CCL × ratio (el ratio sale de `portfolio_positions`). Sin precio o sin ratio no se estima nada. Objetivo se supera con precio ≥ nivel, stop loss con precio ≤ nivel; las alertas de entrada solo informan la distancia. El puntaje del checklist es el peso de los indicadores marcados sobre el peso total. Todo en solo lectura.

## Método de cálculo y límites
Costo promedio ponderado por (cartera, ticker); comisión de compra suma al costo, comisión de venta resta del resultado; USD con el CCL de cada operación (si falta, no se estima); las ventas se asignan al período por fecha de venta. No hay precios de mercado en la base, así que no se muestran resultado no realizado ni patrimonio a mercado.
