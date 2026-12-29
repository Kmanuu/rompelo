import { describe, expect, it } from 'vitest';
import { AlmacenMemoria } from '../../src/motor/almacen-memoria';
import { Integracion, type Aviso } from '../../src/motor/integracion';
import { ErrorErp, type Pedido } from '../../src/motor/tipos';
import { firmar, firmaValida } from '../../src/servidor/http';
import { RelojFalso } from '../../src/sim/tiempo';

const pedido = (ref: string): Pedido => ({ ref, cliente: 'Bar', nif: 'B12345674', lineas: [{ nombre: 'Botijo', unidades: 1, precioCent: 100 }] });

function montar(crear: (p: Pedido, clave: string) => Promise<{ id: string }>, ajustes = {}) {
  const reloj = new RelojFalso();
  const almacen = new AlmacenMemoria(reloj);
  const avisos: Aviso[] = [];
  const i = new Integracion({ almacen, erp: { crear }, tienda: { pedidosDesde: async () => [] }, reloj, azar: () => 1, avisar: (a) => avisos.push(a), ajustes });
  return { reloj, almacen, avisos, i, fila: (ref: string) => almacen.filas.get(ref)! };
}

describe('motor', () => {
  it('el mismo aviso dos veces se guarda una', async () => {
    const { i } = montar(async () => ({ id: '1' }));
    expect([await i.recibir(pedido('A')), await i.recibir(pedido('A'))]).toEqual([true, false]);
  });

  it('un pedido mal hecho se aparta a la primera y, corregido, entra', async () => {
    let llamadas = 0;
    const { i, fila, almacen } = montar(async (p) => { llamadas++; if (p.nif === 'mal') throw new ErrorErp('datos', 'NIF'); return { id: '1' }; });
    await i.recibir({ ...pedido('A'), nif: 'mal' });
    await i.vuelta(); await i.vuelta();
    expect([fila('A').estado, llamadas]).toEqual(['apartado', 1]);
    expect(await almacen.corregir(pedido('A'))).toBe(true);
    await i.vuelta();
    expect(fila('A').estado).toBe('hecho');
  });

  it('las esperas se doblan hasta el tope', async () => {
    const { i, reloj, avisos } = montar(async () => { throw new ErrorErp('temporal', 'x'); }, { fallosParaCortar: 99 });
    await i.recibir(pedido('A'));
    void i.trabajar();
    await reloj.hasta(400_000);
    expect(avisos.flatMap((a) => (a.tipo === 'aplazado' ? [a.dentroDeMs] : [])).slice(0, 8)).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]);
  });

  it('un límite de peticiones se respeta y no cuenta como avería', async () => {
    let n = 0;
    const { i, reloj, avisos } = montar(async () => { if (n++ < 6) throw new ErrorErp('limite', '429', 3_000); return { id: '1' }; });
    await i.recibir(pedido('A'));
    void i.trabajar();
    await reloj.hasta(2_900);
    expect(n).toBe(1);
    await reloj.hasta(60_000);
    expect(avisos.some((a) => a.tipo === 'cortado')).toBe(false);
    expect(avisos.at(-1)).toEqual({ tipo: 'hecho', ref: 'A' });
  });

  it('un pedido que falla siempre no tapa a los demás', async () => {
    const { i, reloj, fila } = montar(async (p) => { if (p.ref === 'V') throw new ErrorErp('temporal', '500'); return { id: p.ref }; });
    await i.recibir(pedido('V'));
    void i.trabajar();
    for (let k = 0; k < 40; k++) { await i.recibir(pedido(`P${k}`)); await reloj.hasta(reloj.ahora() + 10_000); }
    expect(fila('V')).toMatchObject({ estado: 'apartado', error: 'Falla siempre: 500' });
    for (let k = 0; k < 40; k++) expect(fila(`P${k}`).estado).toBe('hecho');
  });

  it('quien perdió el turno ya no puede apartar ni aplazar', async () => {
    const { almacen, reloj, fila } = montar(async () => ({ id: '1' }));
    await almacen.guardar(pedido('A'));
    const [viejo] = await almacen.reservar(1, 1_000);
    await reloj.hasta(1_500);
    const [nuevo] = await almacen.reservar(1, 1_000);
    await almacen.apartar(viejo!, 'tarde');
    expect(fila('A')).toMatchObject({ estado: 'pendiente', turno: nuevo!.turno });
  });

  it('no arranca si el turno puede caducar antes que la petición', () => {
    expect(() => montar(async () => ({ id: '1' }), { turnoMs: 1_000 })).toThrow('turnoMs');
  });
});

it('solo vale la firma hecha con el secreto y sobre ese mismo cuerpo', () => {
  const f = firmar('hola', 's');
  expect([firmaValida('hola', f, 's'), firmaValida('hole', f, 's'), firmaValida('hola', f, 'x'), firmaValida('hola', undefined, 's'), firmaValida('hola', 'ñ'.repeat(32), 's')])
    .toEqual([true, false, false, false, false]);
});
