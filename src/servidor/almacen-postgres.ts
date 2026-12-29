import { readFileSync } from 'node:fs';
import type pg from 'pg';
import type { Almacen, Pedido, Trabajo } from '../motor/tipos';

/** Usa siempre el reloj de la base de datos: varios servidores no tienen la misma hora. */
export class AlmacenPostgres implements Almacen {
  constructor(private readonly db: pg.Pool) {}

  async preparar() {
    // El cerrojo evita que dos servidores que arrancan a la vez creen las tablas a la vez.
    const c = await this.db.connect();
    try {
      await c.query('select pg_advisory_lock(7301)');
      await c.query(readFileSync(new URL('./esquema.sql', import.meta.url), 'utf8'));
    } finally {
      await c.query('select pg_advisory_unlock(7301)').catch(() => undefined);
      c.release();
    }
  }

  async guardar(pedido: Pedido) {
    const r = await this.db.query('insert into bandeja (ref, pedido) values ($1, $2) on conflict (ref) do nothing', [pedido.ref, pedido]);
    return r.rowCount === 1;
  }

  async reservar(max: number, turnoMs: number): Promise<Trabajo[]> {
    // skip locked: dos servidores nunca cogen el mismo pedido ni se esperan entre ellos.
    const { rows } = await this.db.query(
      `update bandeja b
          set intentos = b.intentos + 1, turno = gen_random_uuid(), siguiente = now() + $2 * interval '1 ms'
         from (select ref from bandeja where estado = 'pendiente' and siguiente <= now()
                order by intentos, siguiente limit $1 for update skip locked) libres
        where b.ref = libres.ref
      returning b.pedido, b.turno, b.intentos, b.fallos_solo_suyos as "fallosSoloSuyos"`, [max, turnoMs]);
    return rows;
  }

  async hecho(ref: string, idErp: string) {
    await this.db.query(`update bandeja set estado = 'hecho', id_erp = $2, turno = null, error = null where ref = $1`, [ref, idErp]);
  }

  async aplazar(t: Trabajo, dentroDeMs: number, error: string, soloSuyo: boolean) {
    await this.db.query(
      `update bandeja set siguiente = now() + $3 * interval '1 ms', turno = null, error = $4, fallos_solo_suyos = fallos_solo_suyos + $5
        where ref = $1 and turno = $2 and estado = 'pendiente'`, [t.pedido.ref, t.turno, dentroDeMs, error, soloSuyo ? 1 : 0]);
  }

  async apartar(t: Trabajo, motivo: string) {
    await this.db.query(
      `update bandeja set estado = 'apartado', turno = null, error = $3 where ref = $1 and turno = $2 and estado = 'pendiente'`,
      [t.pedido.ref, t.turno, motivo]);
  }

  async corregir(pedido: Pedido) {
    const r = await this.db.query(
      `update bandeja set pedido = $2, estado = 'pendiente', intentos = 0, fallos_solo_suyos = 0, siguiente = now(), error = null
        where ref = $1 and estado = 'apartado'`, [pedido.ref, pedido]);
    return r.rowCount === 1;
  }

  async leerMarca() {
    const { rows } = await this.db.query('select ms from marca');
    return Number(rows[0]?.ms ?? 0);
  }

  async guardarMarca(ms: number) {
    await this.db.query('insert into marca (ms) values ($1) on conflict (unica) do update set ms = greatest(marca.ms, excluded.ms)', [ms]);
  }

  async resumen() {
    const { rows } = await this.db.query('select estado, count(*)::int as n from bandeja group by estado');
    return { pendiente: 0, hecho: 0, apartado: 0, ...Object.fromEntries(rows.map((r) => [r.estado, r.n])) };
  }

  async apartados() {
    return (await this.db.query(`select pedido, error, intentos from bandeja where estado = 'apartado' order by creado`)).rows;
  }
}
