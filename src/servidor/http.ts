import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ErrorErp, type Erp, type Pedido, type Tienda } from '../motor/tipos';

export const PedidoSchema = z.object({
  ref: z.string().regex(/^[\w-]{1,40}$/),
  cliente: z.string().min(1).max(200),
  nif: z.string().max(20),
  lineas: z.array(z.object({
    nombre: z.string().min(1).max(200),
    unidades: z.number().int().positive(),
    precioCent: z.number().int().nonnegative(),
  })).min(1),
});

export const firmar = (cuerpo: string, secreto: string) => createHmac('sha256', secreto).update(cuerpo).digest('hex');

export function firmaValida(cuerpo: string, firma: string | undefined, secreto: string) {
  const buena = Buffer.from(firmar(cuerpo, secreto));
  const suya = Buffer.from(firma ?? '');
  return buena.length === suya.length && timingSafeEqual(buena, suya);
}

/** La tienda, por su API. Lo que no se pueda leer se salta, para que un pedido roto no tape a los demás. */
export class TiendaHttp implements Tienda {
  constructor(private readonly url: string, private readonly alSaltar: (x: unknown) => void = () => {}) {}
  async pedidosDesde(ms: number): Promise<Pedido[]> {
    const r = await fetch(`${this.url}/pedidos?desde=${ms}`, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`La tienda respondió ${r.status}`);
    return ((await r.json()) as unknown[]).flatMap((x) => {
      const p = PedidoSchema.safeParse(x);
      if (!p.success) this.alSaltar(x);
      return p.success ? [p.data] : [];
    });
  }
}

/** Un ERP cualquiera con API REST que respete la cabecera Idempotency-Key. */
export class ErpHttp implements Erp {
  constructor(private readonly url: string) {}
  async crear(pedido: Pedido, clave: string) {
    let r: Response;
    try {
      r = await fetch(`${this.url}/pedidos`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': clave }, body: JSON.stringify(pedido),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) { throw new ErrorErp('temporal', e instanceof Error ? e.message : String(e)); }
    if (r.ok) return (await r.json()) as { id: string };
    const texto = (await r.text()).slice(0, 200);
    if (r.status === 429) throw new ErrorErp('limite', 'Demasiadas peticiones', Number(r.headers.get('retry-after') ?? 1) * 1000);
    // 401 y 403 son culpa nuestra (una clave caducada), no del pedido: no se aparta ninguno por eso.
    if (r.status >= 500 || [401, 403, 408].includes(r.status)) throw new ErrorErp('temporal', `${r.status} ${texto}`);
    throw new ErrorErp('datos', texto || `Rechazado con ${r.status}`);
  }
}
