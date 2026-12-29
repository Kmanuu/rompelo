// Contra un Odoo 18 de verdad. Necesita ODOO_URL, ODOO_BASE, ODOO_USUARIO y ODOO_CLAVE.
import { describe, expect, it } from 'vitest';
import { Odoo } from '../../src/odoo/odoo';
import { azar } from '../../src/sim/tiempo';
import { pedidoAlAzar } from '../../src/sim/pedidos';
import { totalCent, type Pedido } from '../../src/motor/tipos';

const { ODOO_URL: url, ODOO_BASE: base = 'taller', ODOO_USUARIO: usuario = 'admin', ODOO_CLAVE: clave = 'admin' } = process.env;
type Venta = { id: number; client_order_ref: string; amount_untaxed: number; order_line: number[] };

describe.skipIf(!url)('Odoo de verdad', () => {
  const odoo = new Odoo({ url: url!, base, usuario, clave });
  const r = azar(Date.now());
  let n = Date.now() % 1e9;
  const pedido = (cambios: Partial<Pedido> = {}): Pedido => { const p = pedidoAlAzar(1, r); return { ...p, ref: `T${n++}`, ...cambios }; };
  const ventas = (ref: string) => odoo.llamar<Venta[]>('sale.order', 'search_read', [[['client_order_ref', '=', ref]], ['client_order_ref', 'amount_untaxed', 'order_line']]);

  it('crea el pedido con sus líneas y su importe', async () => {
    const p = pedido();
    const { id } = await odoo.crear(p, p.ref);
    const v = await ventas(p.ref);
    expect(v).toHaveLength(1);
    expect(String(v[0]!.id)).toBe(id);
    expect(Math.round(v[0]!.amount_untaxed * 100)).toBe(totalCent(p));
    expect(v[0]!.order_line).toHaveLength(p.lineas.length);
  });

  it('repetirlo devuelve el mismo', async () => {
    const p = pedido();
    const a = await odoo.crear(p, p.ref);
    expect(await odoo.crear(p, p.ref)).toEqual(a);
    expect(await ventas(p.ref)).toHaveLength(1);
  });

  it('diez a la vez dejan uno, y con sus líneas justas', async () => {
    const p = pedido({ lineas: [{ nombre: 'Botijo', unidades: 2, precioCent: 2450 }, { nombre: 'Orza', unidades: 1, precioCent: 2775 }] });
    const xs = await Promise.allSettled(Array.from({ length: 10 }, () => odoo.crear(p, p.ref)));
    const malos = xs.flatMap((x) => (x.status === 'rejected' ? [x.reason] : []));
    // Quien pierde la carrera tiene que decir «reinténtalo», nunca «el pedido está mal».
    expect(malos.filter((e) => e.tipo !== 'temporal')).toEqual([]);
    const v = await ventas(p.ref);
    expect(v).toHaveLength(1);
    expect(v[0]!.order_line).toHaveLength(2);
    expect(Math.round(v[0]!.amount_untaxed * 100)).toBe(7675);
  });

  it('un NIF inventado se rechaza por los datos, no se reintenta', async () => {
    await expect(odoo.crear(pedido({ nif: 'B12' }), 'x')).rejects.toMatchObject({ tipo: 'datos' });
  });

  it('un reintento no pisa lo que alguien cambió a mano en Odoo', async () => {
    const p = pedido();
    const { id } = await odoo.crear(p, p.ref);
    await odoo.llamar('sale.order', 'write', [[Number(id)], { client_order_ref: 'cambiado a mano' }]);
    expect(await odoo.crear(p, p.ref)).toEqual({ id });
    expect(await ventas(p.ref)).toHaveLength(0);
  });

  it('un pedido nuevo no pisa el nombre del cliente corregido a mano', async () => {
    const p = pedido();
    await odoo.crear(p, p.ref);
    const cliente = [['vat', '=', `ES${p.nif}`]];
    const [id] = await odoo.llamar<number[]>('res.partner', 'search', [cliente]);
    await odoo.llamar('res.partner', 'write', [[id], { name: 'Nombre corregido' }]);
    const otro = { ...pedido(), cliente: p.cliente, nif: p.nif };
    await odoo.crear(otro, otro.ref);
    expect(await odoo.llamar('res.partner', 'search_read', [cliente, ['name']])).toEqual([{ id, name: 'Nombre corregido' }]);
  });

  it('si Odoo no está o la clave es mala, el fallo es temporal: no se aparta ningún pedido', async () => {
    const p = pedido();
    await expect(new Odoo({ url: 'http://localhost:9', base, usuario, clave }).crear(p, p.ref)).rejects.toMatchObject({ tipo: 'temporal' });
    await expect(new Odoo({ url: url!, base, usuario, clave: 'mala' }).crear(p, p.ref)).rejects.toMatchObject({ tipo: 'temporal' });
  });
});
