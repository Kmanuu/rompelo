// La bandeja en PostgreSQL. Necesita DATABASE_URL (borra y crea sus dos tablas).
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AlmacenPostgres } from '../../src/servidor/almacen-postgres';

const URL_BD = process.env.DATABASE_URL;
const pedido = (ref: string) => ({ ref, cliente: 'Bar', nif: 'B12345674', lineas: [{ nombre: 'Botijo', unidades: 1, precioCent: 100 }] });

describe.skipIf(!URL_BD)('bandeja en PostgreSQL', () => {
  const db = new pg.Pool({ connectionString: URL_BD, max: 20 });
  const a = new AlmacenPostgres(db);
  beforeEach(async () => { await db.query('drop table if exists bandeja, marca'); await a.preparar(); });
  afterAll(() => db.end());

  it('veinte avisos iguales a la vez: solo uno es nuevo', async () => {
    const r = await Promise.all(Array.from({ length: 20 }, () => a.guardar(pedido('A'))));
    expect(r.filter(Boolean)).toHaveLength(1);
  });

  it('veinte servidores a la vez nunca cogen el mismo pedido', async () => {
    for (let i = 0; i < 60; i++) await a.guardar(pedido(`P${i}`));
    const cogidos = (await Promise.all(Array.from({ length: 20 }, () => a.reservar(3, 60_000)))).flat().map((t) => t.pedido.ref);
    expect(new Set(cogidos).size).toBe(cogidos.length);
    expect(cogidos).toHaveLength(60);
  });

  it('si quien lo cogió muere, otro lo recoge y el primero ya no manda', async () => {
    await a.guardar(pedido('A'));
    const [viejo] = await a.reservar(1, 50);
    expect(await a.reservar(1, 50)).toEqual([]);
    await new Promise((r) => { setTimeout(r, 80); });
    const [nuevo] = await a.reservar(1, 60_000);
    expect(nuevo).toMatchObject({ intentos: 2 });
    await a.apartar(viejo!, 'tarde');
    expect(await a.resumen()).toEqual({ pendiente: 1, hecho: 0, apartado: 0 });
    await a.apartar(nuevo!, 'NIF');
    expect(await a.apartados()).toMatchObject([{ error: 'NIF', intentos: 2 }]);
    expect([await a.corregir(pedido('A')), await a.corregir(pedido('A'))]).toEqual([true, false]);
  });

  it('la marca de la conciliación nunca retrocede', async () => {
    await a.guardarMarca(500); await a.guardarMarca(200);
    expect(await a.leerMarca()).toBe(500);
  });
});
