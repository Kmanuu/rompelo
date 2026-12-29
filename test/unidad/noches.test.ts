import { describe, expect, it } from 'vitest';
import type { Pieza } from '../../src/sim/mundo';
import { fallos, noche } from '../../src/sim/noche';

const NOCHES = Number(process.env.NOCHES ?? 200);

async function muchas(sin: Pieza[] = [], cuantas = 60) {
  const t = { conFallo: 0, perdidos: 0, repetidos: 0, pendientes: 0, enBalde: 0 };
  for (let i = 1; i <= cuantas; i++) {
    const n = await noche(i, new Set(sin));
    t.conFallo += Number(fallos(n).length > 0);
    t.perdidos += n.aguanta.perdidos; t.repetidos += n.aguanta.repetidos; t.pendientes += n.pendientes; t.enBalde += n.enBalde;
  }
  return t;
}

it(`${NOCHES} noches malas: ni un pedido perdido, repetido o a medias`, async () => {
  const malas: string[] = [];
  for (let i = 1; i <= NOCHES; i++) {
    const n = await noche(i);
    const f = fallos(n);
    if (f.length) malas.push(`noche ${i}: ${f.join(', ')} (${n.averias.join('; ')})`);
  }
  expect(malas).toEqual([]);
}, 600_000);

it('la misma semilla da la misma noche', async () => {
  expect(await noche(42)).toEqual(await noche(42));
});

// Si el simulador no viera estos fallos, que las noches salgan bien no diría nada.
describe('cada pieza hace falta', () => {
  it('sin clave, hay repetidos', async () => { expect((await muchas(['clave'])).repetidos).toBeGreaterThan(0); }, 60_000);
  it('sin conciliación, se pierden avisos', async () => { expect((await muchas(['conciliacion'])).perdidos).toBeGreaterThan(0); }, 60_000);
  it('sin reintentos, se pierden pedidos', async () => { expect((await muchas(['reintentos'])).perdidos).toBeGreaterThan(0); }, 60_000);
  it('sin caducidad del turno, se atascan', async () => { expect((await muchas(['turno'])).pendientes).toBeGreaterThan(0); }, 60_000);
  it('sin cuarentena, los malos no acaban nunca', async () => { expect((await muchas(['cuarentena'])).pendientes).toBeGreaterThan(0); }, 60_000);
  it('el cortacircuitos no salva pedidos, solo ahorra llamadas', async () => {
    const [con, sin] = [await muchas(), await muchas(['corte'])];
    expect(sin.conFallo).toBe(0);
    expect(sin.enBalde).toBeGreaterThan(con.enBalde * 3);
  }, 60_000);
});
