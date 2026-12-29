export type Linea = { nombre: string; unidades: number; precioCent: number };
export type Pedido = { ref: string; cliente: string; nif: string; lineas: Linea[] };

export const totalCent = (p: Pedido) => p.lineas.reduce((s, l) => s + l.unidades * l.precioCent, 0);

/**
 * Por qué ha fallado el ERP. De esto depende todo lo demás:
 * - temporal: caído, lento o error suyo. Se reintenta.
 * - limite: vamos demasiado deprisa. Se espera lo que pida.
 * - datos: el pedido está mal. Reintentar no lo arregla; lo mira una persona.
 */
export class ErrorErp extends Error {
  constructor(readonly tipo: 'temporal' | 'limite' | 'datos', mensaje: string, readonly esperarMs = 0) {
    super(mensaje);
  }
}

export interface Erp {
  /**
   * Crea el pedido, o devuelve el que ya existe con la misma clave.
   * La clave es lo que permite reintentar sin duplicar.
   */
  crear(pedido: Pedido, clave: string): Promise<{ id: string }>;
}

export interface Tienda {
  /** Pedidos creados desde ese instante, según el reloj de la tienda. */
  pedidosDesde(ms: number): Promise<Pedido[]>;
}

export type Estado = 'pendiente' | 'hecho' | 'apartado';
export type Trabajo = { pedido: Pedido; turno: string; intentos: number; fallosSoloSuyos: number };

/** La bandeja donde se guarda cada pedido antes de hacer nada con él. */
export interface Almacen {
  /** Devuelve false si ese pedido ya estaba. */
  guardar(pedido: Pedido): Promise<boolean>;
  /** Coge pedidos listos para enviar. Si quien los coge muere, vuelven a quedar libres a los `turnoMs`. */
  reservar(max: number, turnoMs: number): Promise<Trabajo[]>;
  hecho(ref: string, idErp: string): Promise<void>;
  aplazar(t: Trabajo, dentroDeMs: number, error: string, soloSuyo: boolean): Promise<void>;
  apartar(t: Trabajo, motivo: string): Promise<void>;
  /** Una persona ha arreglado el pedido apartado: vuelve a la cola. */
  corregir(pedido: Pedido): Promise<boolean>;
  leerMarca(): Promise<number>;
  guardarMarca(ms: number): Promise<void>;
}

/** El tiempo se pide desde fuera para poder probar una noche entera en milisegundos. */
export interface Reloj {
  ahora(): number;
  esperar(ms: number): Promise<void>;
}
