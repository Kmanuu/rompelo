import type { Averias } from './mundo';
import { Mundo, type Cuadre, type Pieza } from './mundo';
import { pedidoAlAzar } from './pedidos';
import { azar, RelojFalso } from './tiempo';

export type Noche = { semilla: number; averias: string[]; deprisa: Cuadre; aguanta: Cuadre; malos: number; venenosos: number; pendientes: number; enBalde: number };

const MIN = 60_000;

/**
 * Una noche mala: 10 minutos de pedidos con averías al azar y después calma.
 * La misma semilla da siempre la misma noche, así que un fallo se puede repetir.
 */
export async function noche(semilla: number, sin: ReadonlySet<Pieza> = new Set()): Promise<Noche> {
  const r = azar(semilla);
  const reloj = new RelojFalso();
  const mundo = new Mundo(reloj, azar(semilla ^ 0x5bd1e995), undefined, sin);
  const averias: string[] = [];
  let malos = 0;
  let venenosos = 0;

  const cuantos = 10 + Math.floor(r() * 40);
  for (let i = 1; i <= cuantos; i++) {
    const malo = r() < 0.06;
    const veneno = !malo && r() < 0.04;
    const pedido = pedidoAlAzar(i, r, malo);
    if (malo) malos++;
    if (veneno) { venenosos++; mundo.erp.aguanta.veneno.add(pedido.ref); mundo.erp.deprisa.veneno.add(pedido.ref); }
    reloj.dentroDe(r() * 10 * MIN, () => mundo.pedir(pedido));
  }
  if (r() < 0.3) {
    const en = r() * 9 * MIN;
    averias.push(`avalancha a los ${Math.round(en / 1000)} s`);
    for (let i = 1; i <= 40; i++) { const p = pedidoAlAzar(cuantos + i, r); reloj.dentroDe(en + r() * 2_000, () => mundo.pedir(p)); }
  }
  for (const averia of ['apagado', 'lento', 'repite'] as (keyof Averias)[]) {
    for (let i = Math.floor(r() * 3); i > 0; i--) {
      const de = r() * 9 * MIN;
      const dura = 5_000 + r() * 3 * MIN;
      averias.push(`${averia} de ${Math.round(de / 1000)} a ${Math.round((de + dura) / 1000)} s`);
      reloj.dentroDe(de, () => { mundo.averias[averia] = true; });
      reloj.dentroDe(de + dura, () => { mundo.averias[averia] = false; });
    }
  }
  for (let i = Math.floor(r() * 4); i > 0; i--) {
    const en = r() * 9 * MIN;
    const fuera = 500 + r() * 90_000;
    averias.push(`muere a los ${Math.round(en / 1000)} s`);
    reloj.dentroDe(en, () => mundo.matar());
    reloj.dentroDe(en + fuera, () => mundo.revivir());
  }

  // Por la mañana la tienda sigue vendiendo, con todo ya en orden.
  for (let i = 1; i <= 25; i++) { const p = pedidoAlAzar(100 + i, r); reloj.dentroDe(12 * MIN + i * MIN, () => mundo.pedir(p)); }

  await reloj.hasta(12 * MIN);
  Object.assign(mundo.averias, { apagado: false, lento: false, repite: false });
  mundo.revivir();
  await reloj.hasta(40 * MIN);
  mundo.integracion.parar();
  const pendientes = [...mundo.almacen.filas.values()].filter((f) => f.estado === 'pendiente').length;
  return { semilla, averias, deprisa: mundo.cuadre('deprisa'), aguanta: mundo.cuadre('aguanta'), malos, venenosos, pendientes, enBalde: mundo.erp.aguanta.llamadasEnBalde };
}

/** Lo que tiene que cumplirse siempre, pase lo que pase durante la noche. */
export function fallos(n: Noche): string[] {
  const { aguanta: a } = n;
  return [
    a.perdidos && `${a.perdidos} pedidos perdidos`,
    a.repetidos && `${a.repetidos} pedidos repetidos`,
    a.descuadreCent && `descuadre de ${a.descuadreCent} céntimos`,
    n.pendientes && `${n.pendientes} pedidos sin terminar`,
    a.apartados !== n.malos + n.venenosos && `${a.apartados} apartados y tenían que ser ${n.malos + n.venenosos}`,
  ].filter((x): x is string => Boolean(x));
}
