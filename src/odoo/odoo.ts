import { ErrorErp, type Erp, type Pedido } from '../motor/tipos';

type Respuesta<T> = { result?: T; error?: { message: string; data?: { name?: string; message?: string } } };
type Carga = { ids: number[] | false; messages: { type: string; message: string }[] };

const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_');

/**
 * Odoo por JSON-RPC. No tiene cabecera de idempotencia, pero sí identificadores
 * externos con una restricción única en su base de datos. Esa es nuestra clave.
 */
export class Odoo implements Erp {
  private uid: Promise<number> | null = null;
  constructor(private readonly c: { url: string; base: string; usuario: string; clave: string }) {}

  async crear(pedido: Pedido, clave: string): Promise<{ id: string }> {
    const ref = slug(clave);
    // Si ya está, no se toca: puede que alguien lo haya cambiado a mano en Odoo.
    const ya = await this.buscar(`pedido_${ref}`);
    if (ya) return ya;

    // Lo mismo con el cliente y las piezas: se crean si faltan, no se pisan.
    const cliente = `rompelo.cliente_${slug(pedido.nif)}`;
    if (!await this.buscar(`cliente_${slug(pedido.nif)}`)) await this.cargar('res.partner', ['id', 'name', 'vat', 'country_id/id'], [[cliente, pedido.cliente, pedido.nif && `ES${pedido.nif}`, 'base.es']]);
    for (const nombre of new Set(pedido.lineas.map((l) => l.nombre))) {
      if (!await this.buscar(`pieza_${slug(nombre)}`)) await this.cargar('product.product', ['id', 'name'], [[`rompelo.pieza_${slug(nombre)}`, nombre]]);
    }

    // Las líneas también llevan identificador. Sin él, un reintento que llegue a la vez
    // que el original no duplicaría el pedido, pero sí lo que lleva dentro.
    const lineas = pedido.lineas.map((l, i) => [
      i ? '' : `rompelo.pedido_${ref}`, i ? '' : cliente, i ? '' : pedido.ref,
      `rompelo.pedido_${ref}_${i + 1}`, `rompelo.pieza_${slug(l.nombre)}`, l.unidades, l.precioCent / 100,
    ]);
    await this.cargar('sale.order', [
      'id', 'partner_id/id', 'client_order_ref', 'order_line/id', 'order_line/product_id/id', 'order_line/product_uom_qty', 'order_line/price_unit',
    ], lineas);
    const creado = await this.buscar(`pedido_${ref}`);
    if (!creado) throw new ErrorErp('temporal', 'Odoo aceptó el pedido pero no aparece');
    return creado;
  }

  /** Llama a cualquier método de un modelo de Odoo. */
  async llamar<T>(modelo: string, metodo: string, args: unknown[], opciones: object = {}): Promise<T> {
    this.uid ??= this.rpc<number | false>('common', 'authenticate', [this.c.base, this.c.usuario, this.c.clave, {}])
      .then((uid) => { if (!uid) throw new ErrorErp('temporal', 'Odoo no acepta el usuario o la clave'); return uid; });
    this.uid.catch(() => { this.uid = null; });
    return this.rpc<T>('object', 'execute_kw', [this.c.base, await this.uid, this.c.clave, modelo, metodo, args, opciones]);
  }

  private async buscar(nombre: string): Promise<{ id: string } | null> {
    const [x] = await this.llamar<{ res_id: number }[]>('ir.model.data', 'search_read',
      [[['module', '=', 'rompelo'], ['name', '=', nombre]], ['res_id']]);
    return x ? { id: String(x.res_id) } : null;
  }

  private async cargar(modelo: string, campos: string[], filas: unknown[][]) {
    const r = await this.llamar<Carga>(modelo, 'load', [campos, filas]);
    if (r.ids) return;
    const motivo = r.messages.find((m) => m.type === 'error')?.message ?? 'Odoo rechazó los datos';
    // Dos cargas a la vez del mismo dato: gana una y la otra se reintenta.
    if (/duplicate key|unique|serialize|concurrent/i.test(motivo)) throw new ErrorErp('temporal', motivo);
    throw new ErrorErp('datos', motivo.replace(/\s+/g, ' ').trim());
  }

  private async rpc<T>(service: string, method: string, args: unknown[]): Promise<T> {
    let r: Respuesta<T>;
    try {
      const h = await fetch(`${this.c.url}/jsonrpc`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { service, method, args } }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!h.ok) throw new Error(`Odoo respondió ${h.status}`);
      r = await h.json() as Respuesta<T>;
    } catch (e) { throw new ErrorErp('temporal', e instanceof Error ? e.message : String(e)); }
    if (r.error) {
      const { name = '', message = r.error.message } = r.error.data ?? {};
      throw new ErrorErp(/ValidationError|UserError/.test(name) ? 'datos' : 'temporal', message);
    }
    return r.result as T;
  }
}
