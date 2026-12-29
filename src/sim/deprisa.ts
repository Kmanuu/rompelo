import { type Erp, type Pedido, type Reloj } from '../motor/tipos';

export type AvisoDeprisa = { tipo: 'enviando' | 'hecho' | 'perdido'; ref: string };

/**
 * La integración que se hace deprisa: llega el aviso, se llama al ERP y, si
 * falla, se prueba tres veces. No es una caricatura: con todo en orden, funciona.
 */
export class Deprisa {
  constructor(private readonly erp: Pick<Erp, 'crear'>, private readonly reloj: Reloj, private readonly avisar: (a: AvisoDeprisa) => void = () => {}) {}

  async recibir(pedido: Pedido): Promise<void> {
    for (let intento = 1; intento <= 3; intento++) {
      this.avisar({ tipo: 'enviando', ref: pedido.ref });
      try {
        await Promise.race([
          this.erp.crear(pedido, ''),
          this.reloj.esperar(5_000).then(() => { throw new Error('Sin respuesta'); }),
        ]);
        return this.avisar({ tipo: 'hecho', ref: pedido.ref });
      } catch { await this.reloj.esperar(1_000); }
    }
    this.avisar({ tipo: 'perdido', ref: pedido.ref });
  }
}
