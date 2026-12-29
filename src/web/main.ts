import '@fontsource/bowlby-one/latin-400.css';
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import './estilos.css';
import { totalCent, type Pedido } from '../motor/tipos';
import { fallos, noche } from '../sim/noche';
import { Mundo, type Averias, type Carril, type Pieza, type Suceso } from '../sim/mundo';
import { pedidoAlAzar } from '../sim/pedidos';
import { azar, RelojFalso } from '../sim/tiempo';
import { Escena } from './escena';

const $ = <T extends HTMLElement>(q: string, en: ParentNode = document) => en.querySelector<T>(q)!;
const euros = (cent: number) => (cent / 100).toLocaleString('es-ES', { maximumFractionDigits: 0, useGrouping: true }) + ' €';
const num = (n: number) => n.toLocaleString('es-ES', { useGrouping: true });
const plural = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;

/** El motor va tres veces más rápido que el reloj de la pared, para no esperar un minuto a la conciliación. */
const VELOCIDAD = 3;
const CADA_CUANTO = 2_600;

type Partida = { reloj: RelojFalso; mundo: Mundo; escenas: Record<Carril, Escena>; pedidos: Map<string, Pedido>; r: () => number; proximo: number; revive: number; cortadoHasta: number; fin: 'no' | 'amaneciendo' | 'si'; amanecer: number };
let p: Partida;

const pista = $('#pista');
const veredicto = $('#veredicto');
const corregir = $<HTMLButtonElement>('#corregir');
const amanecer = $<HTMLButtonElement>('#amanecer');
const botones = [...document.querySelectorAll<HTMLButtonElement>('[data-s]')];
const tablero = [$('.sabotajes'), $('.mandos')];
const boton = (s: string) => botones.find((b) => b.dataset.s === s)!;

function empezar() {
  const reloj = new RelojFalso();
  const r = azar(Date.now());
  const pedidos = new Map<string, Pedido>();
  const contar = (s: Suceso) => {
    if (s.tipo === 'cortado') p.cortadoHasta = s.hastaMs;
    if (s.tipo === 'abierto') p.cortadoHasta = 0;
    p.escenas[s.carril].suceso(s, 'ref' in s && s.ref ? pedidos.get(s.ref) : undefined);
  };
  const mundo = new Mundo(reloj, r, (s) => contar(s));
  p = {
    reloj, mundo, pedidos, r, proximo: 200, revive: 0, cortadoHasta: 0, fin: 'no', amanecer: 0,
    escenas: { deprisa: new Escena($('#c-deprisa canvas'), 'deprisa', mundo), aguanta: new Escena($('#c-aguanta canvas'), 'aguanta', mundo) },
  };
  veredicto.hidden = true;
  for (const x of tablero) x.hidden = false;
  amanecer.disabled = false;
  for (const b of botones) { b.disabled = false; if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', 'false'); }
}

function vender(malo = false) {
  const pedido = pedidoAlAzar(p.pedidos.size + 1, p.r, malo);
  p.pedidos.set(pedido.ref, pedido);
  p.mundo.pedir(pedido);
}

const PISTAS: Record<string, string> = {
  apagado: 'La de arriba tira el pedido al tercer intento. La de abajo lo deja en la balda. Vuelve a encenderlo cuando quieras.',
  lento: 'El ERP apunta el pedido, pero contesta cuando ya nadie espera. La de arriba cree que ha fallado y lo manda otra vez.',
  repite: 'La tienda manda el mismo aviso dos o tres veces. Pasa en tiendas de verdad.',
  matar: 'Los avisos que llegan con el servidor muerto se pierden. La de abajo repasa la tienda cada minuto y los encuentra.',
  avalancha: 'El ERP solo admite ocho peticiones por segundo y rechaza el resto.',
  malo: 'Reintentar no arregla un NIF mal escrito. La de abajo lo aparta para que lo corrija una persona.',
};

for (const b of botones) {
  b.addEventListener('click', () => {
    const s = b.dataset.s!;
    pista.textContent = PISTAS[s]!;
    if (s === 'matar') { p.mundo.matar(); p.revive = p.reloj.ahora() + 15_000; b.disabled = true; return; }
    if (s === 'avalancha') { for (let i = 0; i < 25; i++) p.reloj.dentroDe(i * 90, () => vender()); return; }
    if (s === 'malo') return vender(true);
    const k = s as keyof Averias;
    p.mundo.averias[k] = !p.mundo.averias[k];
    b.setAttribute('aria-pressed', String(p.mundo.averias[k]));
    if (!p.mundo.averias[k]) pista.textContent = 'Arreglado. Mira qué hace cada una con lo que tenía pendiente.';
  });
}

corregir.addEventListener('click', () => {
  for (const { ref } of p.escenas.aguanta.apartadas) {
    const pedido = p.pedidos.get(ref)!;
    const bueno = { ...pedido, nif: pedidoAlAzar(0, p.r).nif };
    p.pedidos.set(ref, bueno);
    void p.mundo.almacen.corregir(bueno);
  }
  pista.textContent = 'Corregido. Vuelve a la cola y entra en el ERP.';
});

amanecer.addEventListener('click', () => {
  Object.assign(p.mundo.averias, { apagado: false, lento: false, repite: false } satisfies Averias);
  p.mundo.revivir();
  p.fin = 'amaneciendo';
  p.amanecer = p.reloj.ahora();
  amanecer.disabled = true;
  for (const b of botones) { b.disabled = true; if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', 'false'); }
  pista.textContent = 'Todo vuelve a funcionar. Esperando a que terminen…';
});

function sentencia() {
  p.fin = 'si';
  const d = p.mundo.cuadre('deprisa');
  const a = p.mundo.cuadre('aguanta');
  const roto = d.perdidos + d.repetidos;
  const lista = [d.perdidos && plural(d.perdidos, 'pedido perdido', 'pedidos perdidos'), d.repetidos && plural(d.repetidos, 'repetido', 'repetidos')].filter(Boolean).join(' y ');
  const h = document.createElement('h2');
  const uno = document.createElement('p');
  const dos = document.createElement('p');
  const otra = document.createElement('button');
  if (roto) {
    h.textContent = `${lista[0]!.toUpperCase()}${lista.slice(1)}`;
    uno.textContent = `Es lo que ha dejado la integración hecha deprisa en ${plural(d.pedidos, 'pedido', 'pedidos')}: ${euros(d.descuadreCent)} de descuadre que alguien tendrá que buscar a mano.`;
  } else {
    h.textContent = 'Esta noche no has roto nada';
    uno.textContent = 'Con todo en orden, las dos funcionan igual de bien. Por eso el problema no se ve hasta que algo falla.';
  }
  const mal = a.perdidos + a.repetidos;
  dos.textContent = mal
    ? `La otra tampoco ha cuadrado: ${a.perdidos} perdidos y ${a.repetidos} repetidos. Eso no debería pasar.`
    : `La otra ha recibido lo mismo: ${plural(a.bien, 'pedido', 'pedidos')} en el ERP, una vez cada uno, y 0 € de descuadre.${a.apartados ? ` ${a.apartados === 1 ? 'Queda 1 apartado' : `Quedan ${a.apartados} apartados`} hasta que alguien corrija el NIF.` : ''}`;
  otra.textContent = 'Otra noche';
  otra.addEventListener('click', () => { empezar(); pista.textContent = 'Noche nueva.'; boton('apagado').focus({ preventScroll: true }); });
  for (const x of tablero) x.hidden = true;
  veredicto.replaceChildren(h, uno, dos, otra);
  veredicto.hidden = false;
  veredicto.focus({ preventScroll: true });
  veredicto.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  pista.textContent = '';
}

function marcador() {
  const poner = (carril: Carril, k: string, v: string, hay = false) => {
    const dd = $(`#c-${carril} [data-k=${k}]`);
    if (dd.textContent !== v) dd.textContent = v;
    dd.parentElement!.classList.toggle('hay', hay);
  };
  const { deprisa, aguanta } = p.escenas;
  let repetidos = 0; let descuadre = 0;
  for (const [ref, n] of deprisa.enErp) if (n > 1) { repetidos += n - 1; descuadre += (n - 1) * totalCent(p.pedidos.get(ref)!); }
  for (const ref of deprisa.rotas) descuadre += totalCent(p.pedidos.get(ref)!);
  poner('deprisa', 'bien', num(deprisa.enErp.size));
  poner('deprisa', 'perdidos', num(deprisa.rotas.size), deprisa.rotas.size > 0);
  poner('deprisa', 'repetidos', num(repetidos), repetidos > 0);
  poner('deprisa', 'descuadre', euros(descuadre), descuadre > 0);
  const c = p.mundo.cuadre('aguanta');
  poner('aguanta', 'bien', num(c.bien));
  poner('aguanta', 'esperando', num(c.perdidos));
  poner('aguanta', 'apartados', num(c.apartados));
  poner('aguanta', 'repetidos', num(c.repetidos), c.repetidos > 0);
  corregir.hidden = c.apartados === 0 || p.fin !== 'no';
}

let antes = performance.now();
async function cuadro(ahora: number) {
  const dt = Math.min(0.05, (ahora - antes) / 1000);
  antes = ahora;
  const q = p;
  if (q.fin !== 'si') {
    const ms = dt * 1000 * (q.fin === 'amaneciendo' ? 24 : VELOCIDAD);
    if (q.fin === 'no' && q.reloj.ahora() >= q.proximo) { vender(); q.proximo = q.reloj.ahora() + CADA_CUANTO * (0.6 + q.r() * 0.8); }
    if (q.revive && q.reloj.ahora() >= q.revive) { q.revive = 0; q.mundo.revivir(); if (q.fin === 'no') boton('matar').disabled = false; }
    await q.reloj.hasta(q.reloj.ahora() + ms);
    for (const e of Object.values(q.escenas)) e.pasar(ms / 1000);
    if (q.fin === 'amaneciendo') {
      const lleva = q.reloj.ahora() - q.amanecer;
      const c = q.mundo.cuadre('aguanta');
      if ((lleva > 20_000 && c.perdidos === 0) || lleva > 300_000) sentencia();
    }
    marcador();
  }
  for (const e of Object.values(q.escenas)) e.pintar(dt, q.reloj.ahora() < q.cortadoHasta);
  requestAnimationFrame(cuadro);
}

// --- Doscientas noches ---
const simular = $<HTMLButtonElement>('#simular');
const resultado = $('#resultado');
const NOCHES = 200;
const LECTURA: Record<string, string> = {
  '': 'Ni un pedido perdido ni repetido. Los apartados son los que venían mal, que es donde tienen que estar.',
  clave: 'No pierde ninguno, pero duplica: cada respuesta que llega tarde acaba en un pedido de más.',
  conciliacion: 'Pierde los avisos que llegaron con el servidor muerto. Nadie se entera, porque nadie los echa de menos.',
  reintentos: 'Un solo fallo basta para dejar un pedido fuera.',
  turno: 'Falla pocas noches, y por eso es de los peores: se queda alguno atascado y cuesta ver por qué.',
  cuarentena: 'Los pedidos mal hechos no entran ni salen, y nadie sabe que hay que corregirlos.',
  corte: 'El resultado es igual de bueno. Esta pieza no salva pedidos: evita llamar miles de veces a un ERP que ya está caído.',
};

simular.addEventListener('click', async () => {
  const pieza = $<HTMLInputElement>('[name=pieza]:checked').value;
  const sin = new Set<Pieza>(pieza ? [pieza as Pieza] : []);
  simular.disabled = true;
  const suma = { deprisa: [0, 0, 0, 0], aguanta: [0, 0, 0, 0] };
  let pedidos = 0; let enBalde = 0;
  const base = Math.floor(Math.random() * 1e6);
  for (let i = 1; i <= NOCHES; i++) {
    const n = await noche(base + i, sin);
    pedidos += n.deprisa.pedidos; enBalde += n.enBalde;
    for (const c of ['deprisa', 'aguanta'] as const) {
      const s = suma[c]; const x = n[c];
      s[0]! += c === 'aguanta' ? Number(fallos(n).length > 0) : Number(x.perdidos + x.repetidos > 0);
      s[1]! += x.perdidos; s[2]! += x.repetidos; s[3]! += x.descuadreCent;
    }
    if (i % 5 === 0) { simular.textContent = `Noche ${i} de ${NOCHES}`; await new Promise((r) => { setTimeout(r); }); }
  }
  simular.disabled = false;
  simular.textContent = `Ejecutar otras ${NOCHES} noches`;
  const fila = (nombre: string, s: number[]) => `<tr><td>${nombre}</td>${[num(s[0]!), num(s[1]!), num(s[2]!), euros(s[3]!)].map((x, i) => `<td class="${s[i] ? 'mal' : 'bien'}">${x}</td>`).join('')}</tr>`;
  const nombre = pieza ? $('[name=pieza]:checked + span b').textContent!.toLowerCase() : '';
  resultado.innerHTML = `<table><thead><tr><th>${num(pedidos)} pedidos</th><th>Noches con fallos</th><th>Perdidos</th><th>Repetidos</th><th>Descuadre</th></tr></thead><tbody>${fila('Hecha deprisa', suma.deprisa)}${fila(`Hecha para aguantar${nombre && `, ${nombre}`}`, suma.aguanta)}</tbody></table><p>${LECTURA[pieza]} Llamadas a un ERP apagado: ${num(enBalde)}.</p>`;
});

addEventListener('resize', () => { for (const e of Object.values(p.escenas)) e.medir(); });
empezar();
void document.fonts.ready.then(() => requestAnimationFrame(cuadro));
