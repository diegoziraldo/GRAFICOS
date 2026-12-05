// functions/api/[[route]].js
//
// API de SOLO LECTURA para el Trading Performance Desk.
// Expone únicamente GET /api/trades, /api/portfolios (y sus posiciones), /api/cauciones,
// /api/alerts, /api/watchlist/us, /api/checklist, /api/journal y /api/health,
// usando la misma lógica (functions/_lib/trades.js y portfolios.js) que tu
// bitácora. No hay rutas POST/PUT/DELETE: este despliegue no puede modificar
// ni borrar operaciones de la base D1.
import { Hono } from 'hono';
import * as trades from '../_lib/trades.js';
import * as portfolios from '../_lib/portfolios.js';
import * as cauciones from '../_lib/cauciones.js';
import * as alerts from '../_lib/alerts.js';
import * as watchlist from '../_lib/watchlist.js';
import * as checklist from '../_lib/checklist.js';
import * as journal from '../_lib/journal.js';

const app = new Hono().basePath('/api');

// Los datos cambian cuando cargás operaciones: nunca cachear.
app.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});

function h(fn) {
  return async (c) => {
    try {
      return await fn(c);
    } catch (err) {
      if (err && err.status) return c.json({ error: err.message }, err.status);
      console.error(err);
      return c.json({ error: 'Error interno' }, 500);
    }
  };
}

app.get('/health', (c) => c.json({ status: 'ok', mode: 'read-only', db: Boolean(c.env.DB) }));
app.get('/trades', h(async (c) => c.json(await trades.getAll(c.env.DB))));
app.get('/portfolios', h(async (c) => c.json(await portfolios.getAllPortfolios(c.env.DB))));
app.get('/cauciones/summary', h(async (c) => c.json(await cauciones.getSummary(c.env.DB))));
app.get('/cauciones', h(async (c) => c.json(await cauciones.getAll(c.env.DB))));
app.get('/alerts', h(async (c) => c.json(await alerts.getAll(c.env.DB))));
app.get('/watchlist/us', h(async (c) => c.json(await watchlist.getAll(c.env.DB))));
app.get('/checklist', h(async (c) => c.json(await checklist.getAll(c.env.DB))));
app.get('/journal', h(async (c) => c.json(await journal.getAll(c.env.DB))));
app.get('/portfolios/:id/positions', h(async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'id inválido' }, 400);
  return c.json(await portfolios.getPositions(c.env.DB, id));
}));

// Cualquier otra ruta /api/* (incluidas escrituras) responde JSON, nunca HTML.
app.notFound((c) => c.json({ error: 'No encontrado (API de solo lectura)' }, 404));

export const onRequest = (context) => app.fetch(context.request, context.env, context);
