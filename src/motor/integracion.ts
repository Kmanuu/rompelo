import { ErrorErp, type Almacen, type Erp, type Pedido, type Reloj, type Tienda, type Trabajo } from './tipos';

export const AJUSTES = {
  /** Envíos a la vez. */
  aLaVez: 4,
  /** Cuánto se espera una respuesta del ERP. */
  limiteMs: 5_000,
  /** Cuánto se reserva un pedido. Tiene que ser mayor que limiteMs. */
  turnoMs: 15_000,
  esperaMinMs: 1_000,
  esperaMaxMs: 60_000,
  /** Fallos seguidos para dejar de llamar al ERP, y cuánto se descansa la primera vez. */
  fallosParaCortar: 5,
  descansoMs: 5_000,
  /** Veces que falla un pedido mientras los demás entran bien, antes de apartarlo. */
  fallosParaApartar: 5,
  conciliarCadaMs: 60_000,
  /** La conciliación mira un poco hacia atrás por si algo llegó justo en el límite. */
  solapeMs: 120_000,
};

export type Aviso =
  | { tipo: 'guardado' | 'enviando' | 'hecho' | 'recuperado'; ref: string }
  | { tipo: 'aplazado'; ref: string; dentroDeMs: number; motivo: string }
  | { tipo: 'apartado'; ref: string; motivo: string }
  | { tipo: 'cortado'; hastaMs: number }
  | { tipo: 'abierto' };

type Piezas = {
  almacen: Almacen; erp: Erp; tienda: Tienda; reloj: Reloj;
  azar?: () => number; avisar?: (a: Aviso) => void; ajustes?: Partial<typeof AJUSTES>;
};

export class Integracion {
  private readonly a: typeof AJUSTES;
  private fallosSeguidos = 0;
  private cortadoHasta = 0;
  private descansos = 0;
  private aciertos = 0;
  /** Cuántos aciertos llevaba el ERP la última vez que falló cada pedido. */
  private readonly aciertosAlFallar = new Map<string, number>();
  private parada = false;

  constructor(private readonly p: Piezas) {
    this.a = { ...AJUSTES, ...p.ajustes };
    if (this.a.turnoMs <= this.a.limiteMs) throw new Error('turnoMs tiene que ser mayor que limiteMs');
  }

  /** Lo único que se hace al recibir un aviso: guardarlo. Enviar viene después. */
  async recibir(pedido: Pedido): Promise<boolean> {
    const nuevo = await this.p.almacen.guardar(pedido);
    if (nuevo) this.avisar({ tipo: 'guardado', ref: pedido.ref });
    return nuevo;
  }

  async trabajar(): Promise<void> {
    while (!this.parada) {
      const n = await this.vuelta();
      await this.p.reloj.esperar(n ? 20 : 500);
    }
  }

  async vigilar(): Promise<void> {
    while (!this.parada) {
      await this.conciliar();
      await this.p.reloj.esperar(this.a.conciliarCadaMs);
    }
  }

  parar() { this.parada = true; }

  /** Envía lo que esté listo. Devuelve cuántos pedidos ha intentado. */
  async vuelta(): Promise<number> {
    if (this.p.reloj.ahora() < this.cortadoHasta) return 0;
    // Tras un corte se prueba con uno solo antes de soltar los demás.
    const probando = this.fallosSeguidos >= this.a.fallosParaCortar;
    const trabajos = await this.p.almacen.reservar(probando ? 1 : this.a.aLaVez, this.a.turnoMs);
    await Promise.all(trabajos.map((t) => this.enviar(t)));
    return trabajos.length;
  }

  private async enviar(t: Trabajo): Promise<void> {
    const { ref } = t.pedido;
    this.avisar({ tipo: 'enviando', ref });
    let id: string;
    try {
      ({ id } = await this.conLimite(this.p.erp.crear(t.pedido, ref)));
    } catch (e) {
      return this.fallo(t, e instanceof ErrorErp ? e : new ErrorErp('temporal', String(e)));
    }
    this.aciertos++;
    if (this.fallosSeguidos >= this.a.fallosParaCortar) this.avisar({ tipo: 'abierto' });
    this.fallosSeguidos = 0;
    this.descansos = 0;
    this.aciertosAlFallar.delete(ref);
    await this.p.almacen.hecho(ref, id);
    this.avisar({ tipo: 'hecho', ref });
  }

  private async fallo(t: Trabajo, e: ErrorErp): Promise<void> {
    const { ref } = t.pedido;
    const ahora = this.p.reloj.ahora();

    if (e.tipo === 'datos') {
      await this.p.almacen.apartar(t, e.message);
      return this.avisar({ tipo: 'apartado', ref, motivo: e.message });
    }
    if (e.tipo === 'limite') {
      this.cortadoHasta = Math.max(this.cortadoHasta, ahora + e.esperarMs);
      return this.aplazar(t, e.esperarMs, e.message, false);
    }

    // ¿Falla el ERP o falla este pedido? Si desde su último fallo han entrado otros, es él.
    const antes = this.aciertosAlFallar.get(ref);
    const soloSuyo = antes !== undefined && this.aciertos > antes;
    this.aciertosAlFallar.set(ref, this.aciertos);
    if (soloSuyo && t.fallosSoloSuyos + 1 >= this.a.fallosParaApartar) {
      this.aciertosAlFallar.delete(ref);
      await this.p.almacen.apartar(t, `Falla siempre: ${e.message}`);
      return this.avisar({ tipo: 'apartado', ref, motivo: `Falla siempre: ${e.message}` });
    }

    this.fallosSeguidos++;
    if (this.fallosSeguidos >= this.a.fallosParaCortar && ahora >= this.cortadoHasta) {
      this.cortadoHasta = ahora + Math.min(this.a.descansoMs * 2 ** this.descansos++, this.a.esperaMaxMs);
      this.avisar({ tipo: 'cortado', hastaMs: this.cortadoHasta });
    }
    const tope = Math.min(this.a.esperaMinMs * 2 ** Math.min(t.intentos - 1, 10), this.a.esperaMaxMs);
    // Con algo de azar, para que no vuelvan todos a la vez y lo tumben otra vez.
    await this.aplazar(t, tope / 2 + (this.p.azar ?? Math.random)() * (tope / 2), e.message, soloSuyo);
  }

  private async aplazar(t: Trabajo, ms: number, motivo: string, soloSuyo: boolean) {
    const dentroDeMs = Math.round(ms);
    await this.p.almacen.aplazar(t, dentroDeMs, motivo, soloSuyo);
    this.avisar({ tipo: 'aplazado', ref: t.pedido.ref, dentroDeMs, motivo });
  }

  /** Repasa los pedidos de la tienda y guarda los que nunca nos llegaron. */
  async conciliar(): Promise<number> {
    const inicio = this.p.reloj.ahora();
    let nuevos = 0;
    try {
      const desde = await this.p.almacen.leerMarca();
      for (const pedido of await this.conLimite(this.p.tienda.pedidosDesde(desde))) {
        if (await this.p.almacen.guardar(pedido)) {
          nuevos++;
          this.avisar({ tipo: 'recuperado', ref: pedido.ref });
        }
      }
      // La marca avanza solo si todo ha ido bien: si se muere a medias, se repasa otra vez.
      await this.p.almacen.guardarMarca(Math.max(desde, inicio - this.a.solapeMs));
    } catch { /* la tienda no contesta: se repite en la próxima ronda sin mover la marca */ }
    return nuevos;
  }

  private conLimite<T>(promesa: Promise<T>): Promise<T> {
    return Promise.race([
      promesa,
      this.p.reloj.esperar(this.a.limiteMs).then(() => {
        // Ojo: que no conteste no quiere decir que no lo haya hecho.
        throw new ErrorErp('temporal', `Sin respuesta en ${this.a.limiteMs / 1000} s`);
      }),
    ]);
  }

  private avisar(a: Aviso) { this.p.avisar?.(a); }
}
