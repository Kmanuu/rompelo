import type { Reloj } from '../motor/tipos';

/** Números al azar que se pueden repetir: misma semilla, misma noche. */
export function azar(semilla: number) {
  let s = semilla >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

type Cita = { en: number; orden: number; hacer: () => void };

/** Un reloj que solo avanza cuando se le dice. Diez minutos pasan en milisegundos. */
export class RelojFalso implements Reloj {
  private t = 0;
  private orden = 0;
  private readonly citas: Cita[] = [];

  ahora() { return this.t; }
  esperar(ms: number) { return new Promise<void>((r) => this.dentroDe(ms, r)); }

  dentroDe(ms: number, hacer: () => void) {
    const cita = { en: this.t + Math.max(0, ms), orden: this.orden++, hacer };
    let i = this.citas.length;
    while (i > 0 && antes(cita, this.citas[i - 1]!)) i--;
    this.citas.splice(i, 0, cita);
  }

  /** Ejecuta en orden todo lo que toque hasta ese instante. */
  async hasta(fin: number) {
    await vaciar();
    while (this.citas.length && this.citas[0]!.en <= fin) {
      const c = this.citas.shift()!;
      this.t = c.en;
      c.hacer();
      await vaciar();
    }
    this.t = Math.max(this.t, fin);
  }
}
const antes = (a: Cita, b: Cita) => a.en < b.en || (a.en === b.en && a.orden < b.orden);

// Deja que terminen todas las promesas en marcha antes de mover el reloj.
function crearVaciar(): () => Promise<void> {
  if (typeof setImmediate === 'function') return () => new Promise((r) => { setImmediate(r); });
  const canal = new MessageChannel();
  const espera: (() => void)[] = [];
  canal.port1.onmessage = () => espera.shift()?.();
  return () => new Promise((r) => { espera.push(r); canal.port2.postMessage(0); });
}
const vaciar = crearVaciar();
