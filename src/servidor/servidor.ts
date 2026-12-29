import { createServer, type IncomingMessage } from 'node:http';
import pg from 'pg';
import { Integracion } from '../motor/integracion';
import type { Erp, Reloj } from '../motor/tipos';
import { Odoo } from '../odoo/odoo';
import { AlmacenPostgres } from './almacen-postgres';
import { ErpHttp, firmaValida, PedidoSchema, TiendaHttp } from './http';

const env = (k: string, d?: string) => process.env[k] ?? d ?? (() => { throw new Error(`Falta la variable ${k}`); })();
const SECRETO = env('SECRETO_AVISOS');
const CLAVE = env('CLAVE_PANEL');

const reloj: Reloj = { ahora: Date.now, esperar: (ms) => new Promise((r) => { setTimeout(r, ms); }) };
const apuntar = (x: object) => console.log(JSON.stringify({ hora: new Date().toISOString(), ...x }));

const db = new pg.Pool({ connectionString: env('DATABASE_URL'), max: 10 });
db.on('error', (e) => apuntar({ tipo: 'base-de-datos', error: e.message }));
const almacen = new AlmacenPostgres(db);
await almacen.preparar();

const erp: Erp = process.env.ODOO_URL
  ? new Odoo({ url: env('ODOO_URL'), base: env('ODOO_BASE'), usuario: env('ODOO_USUARIO'), clave: env('ODOO_CLAVE') })
  : new ErpHttp(env('ERP_URL'));
const integracion = new Integracion({
  almacen, erp, reloj, avisar: apuntar,
  tienda: new TiendaHttp(env('TIENDA_URL'), (x) => apuntar({ tipo: 'pedido-ilegible', pedido: x })),
  ajustes: {
    conciliarCadaMs: Number(env('CONCILIAR_CADA_MS', '60000')),
    limiteMs: Number(env('LIMITE_MS', '5000')),
    turnoMs: Number(env('TURNO_MS', '15000')),
  },
});

async function leer(req: IncomingMessage) {
  const trozos: Buffer[] = [];
  let largo = 0;
  for await (const t of req as AsyncIterable<Buffer>) {
    if ((largo += t.length) > 256_000) throw new Error('Demasiado grande');
    trozos.push(t);
  }
  return Buffer.concat(trozos).toString('utf8');
}
const json = (s: string): unknown => { try { return JSON.parse(s); } catch { return null; } };

const servidor = createServer(async (req, res) => {
  const responder = (codigo: number, cuerpo: object) => {
    res.writeHead(codigo, { 'content-type': 'application/json' }).end(JSON.stringify(cuerpo));
  };
  try {
    const ruta = `${req.method} ${(req.url ?? '').split('?')[0]}`;
    if (ruta === 'GET /salud') return responder(200, { ok: true });

    if (ruta === 'POST /avisos') {
      const cuerpo = await leer(req);
      if (!firmaValida(cuerpo, req.headers['x-firma'] as string | undefined, SECRETO)) return responder(401, { error: 'Firma no válida' });
      const p = PedidoSchema.safeParse(json(cuerpo));
      if (!p.success) return responder(400, { error: 'Pedido ilegible' });
      // Se contesta cuando ya está en la base de datos, nunca antes.
      return responder(202, { nuevo: await integracion.recibir(p.data) });
    }

    if (req.headers.authorization !== `Bearer ${CLAVE}`) return responder(401, { error: 'Falta la clave' });
    if (ruta === 'GET /estado') return responder(200, await almacen.resumen());
    if (ruta === 'GET /apartados') return responder(200, await almacen.apartados());
    if (ruta === 'POST /apartados') {
      const p = PedidoSchema.safeParse(json(await leer(req)));
      if (!p.success) return responder(400, { error: 'Pedido ilegible' });
      return (await almacen.corregir(p.data)) ? responder(200, { ok: true }) : responder(404, { error: 'No está apartado' });
    }
    responder(404, { error: 'No existe' });
  } catch (e) {
    // Un 500 hace que la tienda lo reintente; y si no, lo encuentra la conciliación.
    apuntar({ tipo: 'error', error: String(e) });
    responder(500, { error: 'Error interno' });
  }
});
const puerto = Number(env('PUERTO', '3100'));
servidor.listen(puerto, () => apuntar({ tipo: 'escuchando', puerto }));

/** Si se cae la base de datos, se espera y se sigue. */
async function siempre(hacer: () => Promise<void>) {
  for (;;) {
    try { return await hacer(); } catch (e) { apuntar({ tipo: 'error', error: String(e) }); await reloj.esperar(1_000); }
  }
}
const tareas = [siempre(() => integracion.trabajar()), siempre(() => integracion.vigilar())];

process.on('SIGTERM', async () => {
  integracion.parar();
  servidor.close();
  await Promise.all(tareas);
  await db.end();
  process.exit(0);
});
