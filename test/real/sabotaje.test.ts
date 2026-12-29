// Procesos de verdad y `kill -9` de verdad. Necesita DATABASE_URL.
// Con ODOO_URL, los pedidos acaban en Odoo; sin ella, en un ERP de pega que falla mucho.
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { totalCent, type Pedido } from '../../src/motor/tipos';
import { Odoo } from '../../src/odoo/odoo';
import { firmar } from '../../src/servidor/http';
import { pedidoAlAzar } from '../../src/sim/pedidos';
import { azar } from '../../src/sim/tiempo';

const { DATABASE_URL, ODOO_URL } = process.env;
const CUANTOS = Number(process.env.CUANTOS ?? 200);
const SEMILLA = Number(process.env.SEMILLA ?? Date.now() % 1e6);
const espera = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const escuchar = (f: Parameters<typeof createServer>[1]) => new Promise<{ url: string; cerrar: () => void }>((r) => {
  const s = createServer(f as never).listen(0, () => r({ url: `http://localhost:${(s.address() as AddressInfo).port}`, cerrar: () => { s.closeAllConnections(); s.close(); } }));
});

describe.skipIf(!DATABASE_URL)('sabotaje de verdad', () => {
  const procesos: (ChildProcess | null)[] = [null, null];
  const cerrar: (() => void)[] = [];
  let acabando = false;
  afterAll(() => { acabando = true; procesos.forEach((p) => p?.kill('SIGKILL')); cerrar.forEach((c) => c()); });

  it(`${CUANTOS} pedidos, dos servidores que mueren sin parar (semilla ${SEMILLA})`, async () => {
    const r = azar(SEMILLA);
    const db = new pg.Pool({ connectionString: DATABASE_URL });
    db.on('error', () => undefined);
    await db.query('drop table if exists bandeja, marca');

    const vendidos: { pedido: Pedido; en: number }[] = [];
    const tienda = await escuchar((req, res) => {
      const desde = Number(new URL(req.url!, 'http://x').searchParams.get('desde'));
      res.end(JSON.stringify(vendidos.filter((v) => v.en >= desde).map((v) => v.pedido)));
    });
    const apuntados: { clave: string; totalCent: number }[] = [];
    const averia = { apagado: false, calma: false };
    const erp = await escuchar(async (req, res) => {
      let cuerpo = '';
      for await (const t of req) cuerpo += t;
      if (averia.apagado) return void req.socket.destroy();
      const pedido = JSON.parse(cuerpo) as Pedido;
      const clave = String(req.headers['idempotency-key']);
      const suerte = averia.calma ? 1 : r();
      if (suerte < 0.1) return void res.writeHead(500).end('Error 500');
      if (suerte < 0.15) return void res.writeHead(429, { 'retry-after': '1' }).end();
      if (!/^[A-Z]\d{8}$/.test(pedido.nif)) return void res.writeHead(422).end('NIF no válido');
      let i = apuntados.findIndex((a) => a.clave === clave);
      if (i < 0) i = apuntados.push({ clave, totalCent: totalCent(pedido) }) - 1;
      if (suerte < 0.25) return void req.socket.destroy(); // lo apunta y corta sin contestar
      if (suerte < 0.32) await espera(2_500); // contesta cuando ya nadie espera
      res.end(JSON.stringify({ id: String(i) }));
    });
    cerrar.push(tienda.cerrar, erp.cerrar);

    let muertes = 0;
    const arrancar = (i: number) => {
      if (acabando) return;
      const p = spawn(process.execPath, ['--import', 'tsx', 'src/servidor/servidor.ts'], {
        stdio: 'ignore',
        env: { ...process.env, PUERTO: String(3101 + i), TIENDA_URL: tienda.url, ERP_URL: erp.url, SECRETO_AVISOS: 'secreto', CLAVE_PANEL: 'panel',
          CONCILIAR_CADA_MS: '1500', LIMITE_MS: ODOO_URL ? '5000' : '1000', TURNO_MS: ODOO_URL ? '6000' : '2000' },
      });
      procesos[i] = p;
      p.on('exit', () => { muertes++; setTimeout(() => arrancar(i), 200 + r() * 1_500); });
    };
    arrancar(0);
    arrancar(1);
    await espera(2_500);

    let vendiendo = true;
    const saboteador = (async () => {
      while (vendiendo) {
        await espera(500 + r() * 1_500);
        const s = r();
        if (s < 0.7) procesos[Math.floor(r() * 2)]?.kill('SIGKILL');
        else if (s < 0.85) { averia.apagado = true; await espera(1_500); averia.apagado = false; }
        // Se le cortan todas las conexiones con la base de datos.
        else await db.query('select pg_terminate_backend(pid) from pg_stat_activity where usename = current_user and pid <> pg_backend_pid()').catch(() => undefined);
      }
    })();

    const lote = Date.now().toString(36);
    let sinAviso = 0;
    for (let i = 0; i < CUANTOS; i++) {
      const pedido = { ...pedidoAlAzar(i, r, r() < 0.08), ref: `${lote}-${i}` };
      vendidos.push({ pedido, en: Date.now() });
      const cuerpo = JSON.stringify(pedido);
      // La tienda no insiste: si el servidor está muerto, ese aviso se pierde. A veces lo manda dos veces.
      for (let k = r() < 0.2 ? 2 : 1; k > 0; k--) {
        void fetch(`http://localhost:${3101 + Math.floor(r() * 2)}/avisos`, { method: 'POST', headers: { 'x-firma': firmar(cuerpo, 'secreto') }, body: cuerpo })
          .then((x) => { if (!x.ok) sinAviso++; }, () => { sinAviso++; });
      }
      await espera(60 + r() * 120);
    }
    vendiendo = false;
    await saboteador;
    averia.calma = true;

    const malos = vendidos.filter((v) => v.pedido.nif === 'B12').length;
    let cuenta: Record<string, number> = {};
    for (let i = 0; i < 240; i++) {
      const { rows } = await db.query('select estado, count(*)::int n from bandeja group by 1').catch(() => ({ rows: [] }));
      cuenta = Object.fromEntries(rows.map((x: { estado: string; n: number }) => [x.estado, x.n]));
      if ((cuenta.hecho ?? 0) + (cuenta.apartado ?? 0) === CUANTOS) break;
      await espera(500);
    }
    console.log({ semilla: SEMILLA, pedidos: CUANTOS, muertes, avisosPerdidos: sinAviso, ...cuenta });

    const buenos = vendidos.filter((v) => v.pedido.nif !== 'B12').map((v) => [v.pedido.ref, totalCent(v.pedido)]).sort();
    const enErp = ODOO_URL
      ? (await new Odoo({ url: ODOO_URL, base: process.env.ODOO_BASE!, usuario: process.env.ODOO_USUARIO!, clave: process.env.ODOO_CLAVE! })
        .llamar<{ client_order_ref: string; amount_untaxed: number }[]>('sale.order', 'search_read', [[['client_order_ref', 'like', `${lote}-`]], ['client_order_ref', 'amount_untaxed']]))
        .map((v) => [v.client_order_ref, Math.round(v.amount_untaxed * 100)])
      : apuntados.map((a) => [a.clave, a.totalCent]);
    expect(enErp.sort()).toEqual(buenos);
    expect(cuenta).toEqual({ hecho: CUANTOS - malos, ...(malos && { apartado: malos }) });
    expect(muertes).toBeGreaterThan(3);
    await db.end();
  }, 300_000);
});
