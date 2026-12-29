import type { Carril, Mundo, Suceso } from '../sim/mundo';
import type { Pedido } from '../motor/tipos';
import { cascotes, etiqueta, persiana, sitio, taller, vasija, type Sitio } from './dibujo';

type Donde = 'tienda' | 'balda' | 'camino' | 'erp' | 'mesa' | 'cae' | 'roto';
type Pieza = { ref: string; nombre: string; x: number; y: number; tx: number; ty: number; vx: number; vy: number; donde: Donde; copia: number; esperaRomper: number; giro: number; n: number };

const quieto = matchMedia('(prefers-reduced-motion: reduce)');

/** Convierte lo que cuenta el motor en piezas que se mueven. No decide nada: solo lo dibuja. */
export class Escena {
  readonly piezas: Pieza[] = [];
  readonly enErp = new Map<string, number>();
  readonly rotas = new Set<string>();
  private readonly porRef = new Map<string, Pieza>();
  private readonly c: CanvasRenderingContext2D;
  private s!: Sitio;
  private bajada = 0;
  private t = 0;
  private n = 0;

  constructor(private readonly lienzo: HTMLCanvasElement, private readonly carril: Carril, private readonly mundo: Mundo) {
    this.c = lienzo.getContext('2d')!;
    this.medir();
  }

  medir() {
    const { clientWidth: w, clientHeight: h } = this.lienzo;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.lienzo.width = w * dpr; this.lienzo.height = h * dpr;
    this.c.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.s = sitio(w, h);
  }

  suceso(e: Suceso, pedido?: Pedido) {
    const { s } = this;
    if (e.tipo === 'pedido') {
      const p: Pieza = { ref: e.ref!, nombre: pedido!.lineas[0]!.nombre, x: s.tienda, y: s.cinta, tx: s.servidor, ty: s.cinta, vx: 0, vy: 0, donde: 'tienda', copia: 1, esperaRomper: 0, giro: 0, n: this.n++ };
      this.piezas.push(p); this.porRef.set(p.ref, p);
      return;
    }
    if (e.tipo === 'muere') {
      for (const p of this.porRef.values()) {
        if (p.donde !== 'camino') continue;
        // El que va de camino puede llegar igual: el ERP quizá ya lo tenía.
        if (this.carril === 'deprisa') p.esperaRomper = 5; else p.donde = 'balda';
      }
      return;
    }
    const p = 'ref' in e && e.ref ? this.porRef.get(e.ref) : undefined;
    if (!p) return;
    switch (e.tipo) {
      case 'aviso-perdido':
        if (this.carril === 'deprisa' && p.donde === 'tienda') p.esperaRomper = 0.6;
        break;
      case 'enviando': if (!this.enErp.has(p.ref) && p.donde !== 'cae' && p.donde !== 'roto') { p.donde = 'camino'; p.esperaRomper = 0; } break;
      case 'guardado': case 'aplazado': case 'recuperado': if (!this.enErp.has(p.ref)) p.donde = 'balda'; break;
      case 'apartado': p.donde = 'mesa'; break;
      case 'perdido': if (!this.enErp.has(p.ref)) this.tirar(p); break;
      case 'en-erp':
        this.enErp.set(p.ref, e.copia);
        if (e.copia === 1) { p.donde = 'erp'; p.giro = 0; p.esperaRomper = 0; this.rotas.delete(p.ref); } else this.piezas.push({ ...p, x: s.puerta, y: s.cinta, donde: 'erp', copia: e.copia, n: this.n++ });
        break;
    }
  }

  get apartadas() { return [...this.porRef.values()].filter((p) => p.donde === 'mesa'); }

  private tirar(p: Pieza) {
    if (p.donde === 'cae' || p.donde === 'roto') return;
    p.donde = 'cae'; p.vy = -90 - (p.n % 3) * 50;
    // Cada una cae en un sitio distinto, para que se vea cuántas van.
    const { s } = this;
    const donde = s.tienda + ((p.n * 0.618) % 1) * (s.puerta - s.tienda - s.lado);
    const vuelo = (-p.vy + Math.sqrt(p.vy ** 2 + 1800 * Math.max(0, s.suelo - p.y))) / 900;
    p.vx = (donde - p.x) / vuelo; this.rotas.add(p.ref);
  }

  private colocar() {
    const { s } = this;
    const balda = this.piezas.filter((p) => p.donde === 'balda');
    // En la tienda ya no caben más de seis: el resto se amontona detrás.
    const [a, b] = s.balda;
    const paso = Math.min(s.lado * 0.95, (b - a - s.lado) / Math.max(1, balda.length - 1));
    balda.forEach((p, i) => { p.tx = a + s.lado / 2 + i * paso; p.ty = s.baldaY + 1; });
    this.piezas.filter((p) => p.donde === 'mesa').forEach((p, i) => { p.tx = s.mesa - 22 + (i % 3) * 22; p.ty = s.suelo - 7; });
    this.piezas.filter((p) => p.donde === 'camino').forEach((p, i) => { p.tx = s.puerta - 10 - (i % 5) * s.lado * 0.55; p.ty = s.cinta; });
    const esperandoEnTienda = this.piezas.filter((p) => p.donde === 'tienda' && !this.mundo.vivo);
    esperandoEnTienda.forEach((p, i) => { p.tx = s.tienda + 8 + Math.min(i, 5) * s.lado * 0.5; p.ty = s.cinta; });
    const [ea, eb] = s.almacen;
    const lado = s.lado * 0.62;
    const columnas = Math.max(3, Math.floor((eb - ea - 10) / (lado * 0.95)));
    const filas = Math.max(2, Math.floor((s.suelo - s.h * 0.14 - 14) / (lado * 0.98)));
    const cabe = columnas * filas;
    const dentro = this.piezas.filter((p) => p.donde === 'erp').sort((x, y) => x.n - y.n);
    // Cuando se llena, las más viejas se van al fondo del almacén y dejan de dibujarse.
    while (dentro.length > cabe) this.piezas.splice(this.piezas.indexOf(dentro.shift()!), 1);
    dentro.forEach((p, i) => { p.tx = ea + 6 + lado / 2 + (i % columnas) * lado * 0.95; p.ty = s.suelo - 4 - Math.floor(i / columnas) * lado * 0.98; });
    const rotas = this.piezas.filter((p) => p.donde === 'roto');
    while (rotas.length > 45) this.piezas.splice(this.piezas.indexOf(rotas.shift()!), 1);
  }

  /** Lo que se acumula en el tiempo del motor, no en el de la pantalla. */
  pasar(dtMotor: number) {
    for (const p of this.piezas) {
      if (p.esperaRomper > 0 && (p.esperaRomper -= dtMotor) <= 0 && !this.enErp.has(p.ref)) this.tirar(p);
    }
  }

  pintar(dt: number, cortado: boolean) {
    const { c, s } = this;
    this.t += quieto.matches ? 0 : dt;
    const { averias, vivo } = this.mundo;
    this.colocar();
    const k = quieto.matches ? 1 : 1 - Math.exp(-dt * 6.5);
    this.bajada += ((averias.apagado ? 1 : 0) - this.bajada) * (quieto.matches ? 1 : 1 - Math.exp(-dt * 9));
    for (const p of this.piezas) {
      if (p.donde === 'cae') {
        p.vy += 900 * dt; p.y += p.vy * dt; p.x += p.vx * dt; p.giro += dt * 4;
        if (p.y >= s.suelo) { p.y = s.suelo; p.donde = 'roto'; }
      } else if (p.donde !== 'roto') { p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; }
    }
    taller(c, s, { aguanta: this.carril === 'aguanta', vivo, apagado: averias.apagado, lento: averias.lento, cortado, persiana: this.bajada, t: this.t });
    const orden: Donde[] = ['roto', 'erp'];
    for (const d of orden) for (const p of this.piezas) if (p.donde === d) this.una(p);
    persiana(c, s, this.bajada);
    for (const p of this.piezas) if (!orden.includes(p.donde)) this.una(p);
    if (this.apartadas.length) etiqueta(c, 'NIF mal', s.mesa, s.suelo - 7 - s.lado - 4, s.w < 640 ? 11.5 : 12.5);
  }

  private una(p: Pieza) {
    const { c, s } = this;
    if (p.donde === 'roto') return cascotes(c, p.x, p.y, s.lado, p.n);
    const lado = p.donde === 'erp' ? s.lado * 0.62 : s.lado;
    vasija(c, p.nombre, p.x, p.y, lado, p.giro);
    // Los repetidos llevan una cruz: son pedidos que el cliente no ha hecho.
    if (p.copia > 1) { c.strokeStyle = '#a8512b'; c.lineWidth = 3; const r = lado * 0.3; const y = p.y - lado * 0.4; c.beginPath(); c.moveTo(p.x - r, y - r); c.lineTo(p.x + r, y + r); c.moveTo(p.x + r, y - r); c.lineTo(p.x - r, y + r); c.stroke(); }
  }
}
