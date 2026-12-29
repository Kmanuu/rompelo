import { AlmacenMemoria } from '../motor/almacen-memoria';
import { Integracion, type Aviso } from '../motor/integracion';
import { ErrorErp, totalCent, type Almacen, type Erp, type Pedido, type Reloj, type Tienda, type Trabajo } from '../motor/tipos';
import { Deprisa, type AvisoDeprisa } from './deprisa';
import type { RelojFalso } from './tiempo';

export type Averias = { apagado: boolean; lento: boolean; repite: boolean };
/** Piezas que se le pueden quitar al motor para ver si hacían falta. */
export type Pieza = 'clave' | 'reintentos' | 'turno' | 'conciliacion' | 'cuarentena' | 'corte';
export type Carril = 'deprisa' | 'aguanta';
export type Suceso =
  | { t: number; carril: Carril; tipo: 'pedido' | 'aviso-perdido' | 'muere' | 'vuelve'; ref?: string }
  | { t: number; carril: Carril; tipo: 'en-erp'; ref: string; copia: number }
  | ({ t: number; carril: 'deprisa' } & AvisoDeprisa)
  | ({ t: number; carril: 'aguanta' } & Aviso);

/** Un ERP de mentira con las manías de los de verdad. */
export class ErpFalso implements Erp {
  /** Veces que lo han llamado estando apagado. */
  llamadasEnBalde = 0;
  readonly pedidos: { id: string; clave: string; ref: string; totalCent: number }[] = [];
  /** Pedidos que lo hacen fallar siempre, sin explicar por qué. */
  readonly veneno = new Set<string>();
  private ventana = 0;
  private enVentana = 0;

  constructor(
    private readonly reloj: RelojFalso, private readonly azar: () => number, private readonly averias: Averias,
    private readonly alCrear: (ref: string, copia: number) => void = () => {}, private readonly porSegundo = 8,
  ) {}

  async crear(pedido: Pedido, clave: string): Promise<{ id: string }> {
    await this.reloj.esperar(20 + this.azar() * 60);
    if (this.averias.apagado) this.llamadasEnBalde++;
    if (this.averias.apagado) throw new ErrorErp('temporal', 'El ERP no contesta');
    const segundo = Math.floor(this.reloj.ahora() / 1000);
    if (segundo !== this.ventana) { this.ventana = segundo; this.enVentana = 0; }
    if (++this.enVentana > this.porSegundo) throw new ErrorErp('limite', 'Demasiadas peticiones', 1_000);
    if (!/^[A-Z]\d{8}$/.test(pedido.nif)) throw new ErrorErp('datos', `NIF no válido: «${pedido.nif}»`);
    if (this.veneno.has(pedido.ref)) throw new ErrorErp('temporal', 'Error 500');
    // Lo peor que puede hacer: apuntarlo bien y contestar cuando ya nadie espera.
    if (this.averias.lento) {
      await this.reloj.esperar(this.azar() * 4_000);
      const r = this.apuntar(pedido, clave);
      await this.reloj.esperar(3_000 + this.azar() * 9_000);
      return r;
    }
    await this.reloj.esperar(80 + this.azar() * 250);
    return this.apuntar(pedido, clave);
  }

  private apuntar(pedido: Pedido, clave: string) {
    const ya = clave && this.pedidos.find((p) => p.clave === clave);
    if (ya) return { id: ya.id };
    const nuevo = { id: `S${String(this.pedidos.length + 1).padStart(5, '0')}`, clave, ref: pedido.ref, totalCent: totalCent(pedido) };
    this.pedidos.push(nuevo);
    this.alCrear(pedido.ref, this.pedidos.filter((p) => p.ref === pedido.ref).length);
    return { id: nuevo.id };
  }
}

export type Cuadre = { pedidos: number; bien: number; perdidos: number; repetidos: number; apartados: number; descuadreCent: number };

/** Una tienda y dos integraciones, con los mismos pedidos y las mismas averías. */
export class Mundo {
  readonly averias: Averias = { apagado: false, lento: false, repite: false };
  readonly tienda: { pedido: Pedido; en: number }[] = [];
  readonly erp: Record<Carril, ErpFalso>;
  readonly almacen: AlmacenMemoria;
  vivo = true;
  integracion!: Integracion;
  private deprisa!: Deprisa;

  constructor(private readonly reloj: RelojFalso, private readonly azar: () => number, private readonly contar: (s: Suceso) => void = () => {}, readonly sin: ReadonlySet<Pieza> = new Set()) {
    const erp = (carril: Carril) => new ErpFalso(reloj, azar, this.averias, (ref, copia) => this.suceso({ carril, tipo: 'en-erp', ref, copia }));
    this.erp = { deprisa: erp('deprisa'), aguanta: erp('aguanta') };
    this.almacen = new AlmacenMemoria(reloj);
    this.arrancar();
  }

  pedir(pedido: Pedido) {
    this.tienda.push({ pedido, en: this.reloj.ahora() });
    this.suceso({ carril: 'deprisa', tipo: 'pedido', ref: pedido.ref });
    this.suceso({ carril: 'aguanta', tipo: 'pedido', ref: pedido.ref });
    const veces = this.averias.repite ? 2 + Math.floor(this.azar() * 2) : 1;
    for (let i = 0; i < veces; i++) this.reloj.dentroDe(30 + i * (100 + this.azar() * 900), () => this.avisar(pedido));
  }

  /** Como un `kill -9`: lo que estaba a medias se queda a medias. */
  matar() {
    if (!this.vivo) return;
    this.vivo = false;
    for (const carril of ['deprisa', 'aguanta'] as const) this.suceso({ carril, tipo: 'muere' });
  }

  revivir() {
    if (this.vivo) return;
    this.vivo = true;
    this.arrancar();
    for (const carril of ['deprisa', 'aguanta'] as const) this.suceso({ carril, tipo: 'vuelve' });
  }

  cuadre(carril: Carril): Cuadre {
    const { pedidos } = this.erp[carril];
    let bien = 0; let perdidos = 0; let repetidos = 0; let apartados = 0; let descuadreCent = 0;
    for (const { pedido } of this.tienda) {
      const suyos = pedidos.filter((p) => p.ref === pedido.ref);
      const apartado = carril === 'aguanta' && this.almacen.filas.get(pedido.ref)?.estado === 'apartado';
      if (suyos.length === 1) bien++;
      else if (suyos.length > 1) repetidos += suyos.length - 1;
      else if (apartado) apartados++;
      else perdidos++;
      if (!apartado) descuadreCent += Math.abs(suyos.reduce((s, p) => s + p.totalCent, 0) - totalCent(pedido));
    }
    return { pedidos: this.tienda.length, bien, perdidos, repetidos, apartados, descuadreCent };
  }

  private avisar(pedido: Pedido) {
    if (!this.vivo) {
      for (const carril of ['deprisa', 'aguanta'] as const) this.suceso({ carril, tipo: 'aviso-perdido', ref: pedido.ref });
      return;
    }
    void this.deprisa.recibir(pedido);
    void this.integracion.recibir(pedido);
  }

  /** Cada arranque es un proceso nuevo: no recuerda nada, solo tiene la bandeja. */
  private arrancar() {
    const vida = { sigue: true };
    const matar = this.matar.bind(this);
    this.matar = () => { vida.sigue = false; matar(); };
    // Un proceso muerto no hace nada más, ni siquiera con respuestas que lleguen luego.
    const mientrasViva = <T extends object>(obj: T): T => new Proxy(obj, {
      get: (o, k) => {
        const v = Reflect.get(o, k);
        if (typeof v !== 'function' || k === 'ahora') return typeof v === 'function' ? v.bind(o) : v;
        return (...args: unknown[]) => new Promise((si, no) => {
          if (!vida.sigue) return;
          Promise.resolve(v.apply(o, args)).then((x) => vida.sigue && si(x), (e) => vida.sigue && no(e));
        });
      },
    });
    const reloj = mientrasViva<Reloj>(this.reloj);
    const tienda: Tienda = { pedidosDesde: async (ms) => this.tienda.filter((x) => x.en >= ms).map((x) => x.pedido) };
    this.deprisa = new Deprisa(mientrasViva(this.erp.deprisa), reloj, (a) => this.suceso({ carril: 'deprisa', ...a }));
    this.integracion = new Integracion({
      ...this.quitarPiezas({ almacen: mientrasViva(this.almacen), erp: mientrasViva(this.erp.aguanta), tienda: mientrasViva(tienda) }), reloj, azar: this.azar,
      avisar: (a) => this.suceso({ carril: 'aguanta', ...a }),
    });
    void this.integracion.trabajar();
    void this.integracion.vigilar();
  }

  /** El motor no cambia: se le estropea lo que tiene alrededor. */
  private quitarPiezas(piezas: { almacen: Almacen; erp: Erp; tienda: Tienda }) {
    const { sin } = this;
    const { almacen, erp, tienda } = piezas;
    const crear = async (p: Pedido, clave: string) => {
      try { return await erp.crear(p, sin.has('clave') ? '' : clave); } catch (e) {
        if (sin.has('cuarentena') && e instanceof ErrorErp && e.tipo === 'datos') throw new ErrorErp('temporal', e.message);
        throw e;
      }
    };
    const otro = <T extends object>(base: T, cambios: Partial<T>): T => new Proxy(base, {
      get: (o, k) => { const v = (cambios as Record<PropertyKey, unknown>)[k] ?? Reflect.get(o, k); return typeof v === 'function' ? v.bind(o) : v; },
    });
    return {
      erp: { crear },
      tienda: sin.has('conciliacion') ? { pedidosDesde: async () => [] } : tienda,
      almacen: otro(almacen, {
        ...(sin.has('turno') && { reservar: (max: number) => almacen.reservar(max, 1e12) }),
        ...(sin.has('reintentos') && { aplazar: (t: Trabajo, _ms: number, error: string, suyo: boolean) => almacen.aplazar(t, 1e12, error, suyo) }),
        ...(sin.has('cuarentena') && { apartar: (t: Trabajo, m: string) => almacen.aplazar(t, 60_000, m, false) }),
      }),
      ajustes: sin.has('corte') ? { fallosParaCortar: Infinity } : {},
    };
  }

  private suceso(s: Record<string, unknown>) { this.contar({ t: this.reloj.ahora(), ...s } as Suceso); }
}
