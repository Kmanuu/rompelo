import type { Almacen, Estado, Pedido, Reloj, Trabajo } from './tipos';

export type Fila = {
  pedido: Pedido; estado: Estado; intentos: number; fallosSoloSuyos: number;
  siguiente: number; turno: string | null; idErp: string | null; error: string | null;
};

/** Misma conducta que la de PostgreSQL. La usan el simulador y la demo. */
export class AlmacenMemoria implements Almacen {
  readonly filas = new Map<string, Fila>();
  private marca = 0;
  private turnos = 0;
  constructor(private readonly reloj: Pick<Reloj, 'ahora'>) {}

  async guardar(pedido: Pedido) {
    if (this.filas.has(pedido.ref)) return false;
    this.filas.set(pedido.ref, {
      pedido, estado: 'pendiente', intentos: 0, fallosSoloSuyos: 0, siguiente: this.reloj.ahora(), turno: null, idErp: null, error: null,
    });
    return true;
  }

  async reservar(max: number, turnoMs: number): Promise<Trabajo[]> {
    const ahora = this.reloj.ahora();
    return [...this.filas.values()]
      .filter((f) => f.estado === 'pendiente' && f.siguiente <= ahora)
      .sort((a, b) => a.intentos - b.intentos || a.siguiente - b.siguiente)
      .slice(0, max)
      .map((f) => {
        f.intentos++;
        f.siguiente = ahora + turnoMs;
        f.turno = `t${++this.turnos}`;
        return { pedido: f.pedido, turno: f.turno, intentos: f.intentos, fallosSoloSuyos: f.fallosSoloSuyos };
      });
  }

  async hecho(ref: string, idErp: string) {
    const f = this.filas.get(ref)!;
    Object.assign(f, { estado: 'hecho', idErp, turno: null, error: null });
  }

  async aplazar(t: Trabajo, dentroDeMs: number, error: string, soloSuyo: boolean) {
    const f = this.mia(t);
    if (f) Object.assign(f, { siguiente: this.reloj.ahora() + dentroDeMs, turno: null, error, fallosSoloSuyos: f.fallosSoloSuyos + (soloSuyo ? 1 : 0) });
  }

  async apartar(t: Trabajo, motivo: string) {
    const f = this.mia(t);
    if (f) Object.assign(f, { estado: 'apartado', turno: null, error: motivo });
  }

  async corregir(pedido: Pedido) {
    const f = this.filas.get(pedido.ref);
    if (f?.estado !== 'apartado') return false;
    Object.assign(f, { pedido, estado: 'pendiente', intentos: 0, fallosSoloSuyos: 0, siguiente: this.reloj.ahora(), error: null });
    return true;
  }

  async leerMarca() { return this.marca; }
  async guardarMarca(ms: number) { this.marca = ms; }

  /** Quien perdió su turno ya no decide sobre el pedido. */
  private mia(t: Trabajo) {
    const f = this.filas.get(t.pedido.ref);
    return f && f.estado === 'pendiente' && f.turno === t.turno ? f : null;
  }
}
