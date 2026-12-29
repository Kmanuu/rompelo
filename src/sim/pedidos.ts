import type { Pedido } from '../motor/tipos';

export const PIEZAS = [
  { nombre: 'Botijo', precioCent: 2_450 }, { nombre: 'Lebrillo', precioCent: 3_200 }, { nombre: 'Cántaro', precioCent: 3_890 },
  { nombre: 'Orza', precioCent: 2_775 }, { nombre: 'Maceta', precioCent: 1_260 },
];
const CLIENTES = ['Bar La Fuente', 'Casa Lola', 'Hostal El Pozo', 'Vivero Los Olivos', 'Mesón Triana', 'Tienda Alba', 'Jardines Moya', 'Rural Los Patios'];

/** Un NIF de empresa inventado pero con su dígito de control bien puesto. Odoo lo comprueba. */
function nifAlAzar(azar: () => number) {
  const n = String(Math.floor(azar() * 1e7)).padStart(7, '0');
  const suma = [...n].reduce((s, c, i) => {
    const x = Number(c) * (i % 2 ? 1 : 2);
    return s + (x > 9 ? x - 9 : x);
  }, 0);
  return `B${n}${(10 - (suma % 10)) % 10}`;
}

/** Clientes y pedidos inventados. */
export function pedidoAlAzar(n: number, azar: () => number, malo = false): Pedido {
  const de = <T>(xs: readonly T[]) => xs[Math.floor(azar() * xs.length)]!;
  return {
    ref: `P${String(n).padStart(3, '0')}`,
    cliente: de(CLIENTES),
    nif: malo ? 'B12' : nifAlAzar(azar),
    lineas: Array.from({ length: 1 + Math.floor(azar() * 2) }, () => ({ ...de(PIEZAS), unidades: 1 + Math.floor(azar() * 6) })),
  };
}
