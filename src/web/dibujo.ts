// Todo lo que se ve en el taller está dibujado aquí, sin imágenes.
const BORDE = '#7a3f22';
const CLARO = '#f0dcb8';
const SOMBRA = '#d9b98a';
const ANIL = '#234f9e';

type C = CanvasRenderingContext2D;
type Trazo = (c: C) => void;

// Cada pieza ocupa una caja de 40 × 40 con la base en y = 0.
const cuerpos: Record<string, { perfil: Trazo; detalle: Trazo }> = {
  Botijo: {
    perfil: (c) => { c.moveTo(-8, 0); c.bezierCurveTo(-20, -4, -19, -25, -4, -27); c.lineTo(5, -27); c.bezierCurveTo(19, -25, 20, -4, 8, 0); c.closePath(); },
    detalle: (c) => {
      c.beginPath(); c.ellipse(0, -30, 6, 7, 0, Math.PI * 0.95, Math.PI * 2.05); c.lineWidth = 3.4; c.strokeStyle = BORDE; c.stroke(); c.lineWidth = 1.6; c.strokeStyle = CLARO; c.stroke();
      pieza(c, () => { c.moveTo(10, -23); c.lineTo(17, -31); c.lineTo(20, -28); c.lineTo(14, -19); c.closePath(); });
      pieza(c, () => { c.moveTo(-14, -22); c.lineTo(-17, -29); c.lineTo(-11, -30); c.lineTo(-8, -25); c.closePath(); });
    },
  },
  Lebrillo: {
    perfil: (c) => { c.moveTo(-9, 0); c.lineTo(-19, -14); c.lineTo(19, -14); c.lineTo(9, 0); c.closePath(); },
    detalle: (c) => pieza(c, () => c.ellipse(0, -14, 19, 4, 0, 0, Math.PI * 2)),
  },
  Cántaro: {
    perfil: (c) => { c.moveTo(-6, 0); c.bezierCurveTo(-20, -8, -15, -24, -5, -27); c.lineTo(-6, -36); c.lineTo(6, -36); c.lineTo(5, -27); c.bezierCurveTo(15, -24, 20, -8, 6, 0); c.closePath(); },
    detalle: (c) => { c.beginPath(); c.moveTo(6, -33); c.bezierCurveTo(17, -34, 17, -24, 12, -20); c.lineWidth = 3; c.strokeStyle = BORDE; c.stroke(); c.lineWidth = 1.3; c.strokeStyle = CLARO; c.stroke(); },
  },
  Orza: {
    perfil: (c) => { c.moveTo(-9, 0); c.bezierCurveTo(-18, -8, -17, -22, -9, -28); c.lineTo(9, -28); c.bezierCurveTo(17, -22, 18, -8, 9, 0); c.closePath(); },
    detalle: (c) => pieza(c, () => c.rect(-11, -32, 22, 5)),
  },
  Maceta: {
    perfil: (c) => { c.moveTo(-8, 0); c.lineTo(-13, -20); c.lineTo(13, -20); c.lineTo(8, 0); c.closePath(); },
    detalle: (c) => pieza(c, () => c.rect(-15, -26, 30, 7)),
  },
};

function pieza(c: C, camino: () => void) {
  c.beginPath(); camino(); c.fillStyle = CLARO; c.fill(); c.lineWidth = 1.6; c.strokeStyle = BORDE; c.stroke();
}

const hechas = new Map<string, HTMLCanvasElement>();
/** Se dibuja una vez por tamaño y luego se copia. */
export function vasija(c: C, nombre: string, x: number, y: number, lado: number, giro = 0) {
  const dpr = c.getTransform().a;
  const clave = `${nombre}-${lado}-${dpr}`;
  let img = hechas.get(clave);
  if (!img) {
    img = document.createElement('canvas');
    img.width = img.height = Math.ceil(lado * 1.2 * dpr);
    const g = img.getContext('2d')!;
    const e = (lado / 40) * dpr;
    g.setTransform(e, 0, 0, e, img.width / 2, img.height - 3 * e);
    g.lineJoin = 'round';
    const { perfil, detalle } = cuerpos[nombre] ?? cuerpos.Orza!;
    g.beginPath(); perfil(g); g.fillStyle = CLARO; g.fill();
    g.save(); g.clip();
    g.fillStyle = SOMBRA; g.beginPath(); g.ellipse(15, -10, 11, 26, 0.15, 0, 7); g.fill();
    g.strokeStyle = ANIL; g.lineWidth = 2; g.beginPath();
    for (let i = -22; i <= 22; i += 1) g.lineTo(i, -11 + Math.sin(i * 0.9) * 1.7);
    g.stroke(); g.restore();
    g.beginPath(); perfil(g); g.lineWidth = 1.6; g.strokeStyle = BORDE; g.stroke();
    detalle(g);
    hechas.set(clave, img);
  }
  const t = img.width / dpr;
  c.save(); c.translate(x, y); if (giro) c.rotate(giro);
  c.drawImage(img, -t / 2, -t + (3 * lado) / 40, t, t);
  c.restore();
}

export function cascotes(c: C, x: number, y: number, lado: number, semilla: number) {
  c.fillStyle = CLARO; c.strokeStyle = BORDE; c.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) {
    const a = Math.sin(semilla * 12.9 + i * 78.2) * 0.5 + 0.5;
    const px = x + (i - 2) * lado * 0.2 + a * 5;
    const t = lado * (0.1 + a * 0.12);
    c.beginPath(); c.moveTo(px - t, y); c.lineTo(px - t * 0.3, y - t * (0.8 + a)); c.lineTo(px + t, y - t * 0.3); c.lineTo(px + t * 0.7, y); c.closePath(); c.fill(); c.stroke();
  }
}

export type Sitio = { w: number; h: number; suelo: number; cinta: number; lado: number; tienda: number; servidor: number; balda: [number, number]; baldaY: number; mesa: number; puerta: number; almacen: [number, number] };

export function sitio(w: number, h: number): Sitio {
  const chico = w < 640;
  return {
    w, h, suelo: h - 16, cinta: h - (chico ? 44 : 60), lado: chico ? 24 : 34,
    tienda: w * 0.07, servidor: w * 0.27, balda: [w * (chico ? 0.4 : 0.33), w * (chico ? 0.7 : 0.6)], baldaY: h * (chico ? 0.4 : 0.41), mesa: w * 0.53, puerta: w * 0.72,
    almacen: [w * (chico ? 0.735 : 0.75), w * 0.985],
  };
}

const texto = (c: C, t: string, x: number, y: number, px: number, color: string, alinear: CanvasTextAlign = 'center', peso = 700) => {
  c.font = `${peso} ${px}px 'Atkinson Hyperlegible Next Variable', sans-serif`; c.fillStyle = color; c.textAlign = alinear; c.fillText(t, x, y);
};

export function taller(c: C, s: Sitio, e: { aguanta: boolean; vivo: boolean; apagado: boolean; lento: boolean; cortado: boolean; persiana: number; t: number }) {
  const { w, h } = s;
  const zocalo = h * 0.5;
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
  c.fillStyle = ANIL; c.fillRect(0, zocalo, w, h - zocalo);
  c.fillStyle = '#b9683f'; c.fillRect(0, s.suelo, w, h - s.suelo);
  c.strokeStyle = '#a0552f'; c.lineWidth = 1;
  for (let x = 10; x < w; x += 34) { c.beginPath(); c.moveTo(x, s.suelo); c.lineTo(x - 6, h); c.stroke(); }

  // Cinta
  c.fillStyle = '#17346b'; c.fillRect(s.tienda, s.cinta, s.puerta - s.tienda, 9);
  c.fillStyle = '#7f9bd0';
  for (let x = s.tienda + 6 + ((e.vivo ? e.t * 40 : 0) % 22); x < s.puerta - 4; x += 22) c.fillRect(x, s.cinta + 3, 9, 3);
  c.fillStyle = '#17346b';
  for (const x of [0.15, 0.4, 0.62]) c.fillRect(w * x, s.cinta + 9, 5, s.suelo - s.cinta - 9);

  // Tienda: un hueco en la pared con su toldo
  const tw = w * 0.1; const tx = s.tienda - tw / 2; const ty = h * 0.23;
  c.fillStyle = '#17346b'; c.fillRect(tx, ty, tw, s.cinta - ty);
  c.fillStyle = '#ffd98a'; c.fillRect(tx + 4, ty + 4, tw - 8, s.cinta - ty - 4);
  const franja = (tw + 12) / 6;
  for (let i = 0; i < 6; i++) {
    c.fillStyle = i % 2 ? '#fff' : '#b9683f'; c.beginPath(); c.moveTo(tx - 6 + i * franja, ty - 4); c.lineTo(tx - 6 + (i + 1) * franja, ty - 4);
    c.lineTo(tx - 6 + (i + 1) * franja, ty + 13); c.arc(tx - 6 + (i + 0.5) * franja, ty + 13, franja / 2, 0, Math.PI); c.closePath(); c.fill();
    c.strokeStyle = '#8d4a28'; c.lineWidth = 1; c.stroke();
  }
  const px = w < 640 ? 12 : 14.5;
  texto(c, 'Tienda', s.tienda, ty - 11, px, '#14213a');

  // Servidor
  c.save(); c.translate(s.servidor, s.cinta);
  if (!e.vivo) { c.translate(0, 0); c.rotate(-0.16); }
  const sw = w < 640 ? 30 : 44; const sh = w < 640 ? 46 : 66;
  c.fillStyle = e.vivo ? '#2b3b57' : '#5b6474'; c.fillRect(-sw / 2, -sh, sw, sh);
  c.strokeStyle = '#14213a'; c.lineWidth = 2; c.strokeRect(-sw / 2, -sh, sw, sh);
  for (let i = 0; i < 3; i++) {
    c.fillStyle = '#14213a'; c.fillRect(-sw / 2 + 5, -sh + 7 + i * (sh / 3.4), sw - 10, sh / 5);
    c.fillStyle = e.vivo ? (Math.sin(e.t * 7 + i * 2) > -0.4 ? '#8fe08a' : '#3d6b46') : '#6b2a1a'; c.beginPath(); c.arc(sw / 2 - 11, -sh + 7 + i * (sh / 3.4) + sh / 10, 2.6, 0, 7); c.fill();
  }
  c.restore();
  texto(c, e.vivo ? 'Servidor' : 'Servidor muerto', s.servidor, s.cinta - sh - 12, px, e.vivo ? '#14213a' : '#a8512b');

  // La bandeja: una balda donde esperan los pedidos guardados
  if (e.aguanta) {
    const [a, b] = s.balda;
    c.fillStyle = '#8d5a34'; c.fillRect(a, s.baldaY, b - a, 7); c.fillStyle = '#6b4224';
    c.fillRect(a + 14, s.baldaY + 7, 5, 10); c.fillRect(b - 19, s.baldaY + 7, 5, 10);
    c.fillStyle = '#17346b'; c.fillRect(s.mesa - 40, s.suelo - 7, 80, 7);
  }

  // ERP: un mostrador con persiana
  const [ea, eb] = s.almacen; const ey = h * 0.14; const alto = s.suelo - ey;
  c.fillStyle = '#e4e9f1'; c.fillRect(ea, ey, eb - ea, alto);
  c.strokeStyle = '#17346b'; c.lineWidth = 3; c.strokeRect(ea, ey, eb - ea, alto);
  texto(c, e.apagado ? 'ERP apagado' : e.lento ? 'ERP, contesta tarde' : 'ERP', (ea + eb) / 2, ey - 7, px, e.apagado || e.lento ? '#a8512b' : '#14213a');
  if (e.cortado && e.aguanta) texto(c, 'En pausa', s.puerta - 6, s.cinta - 12, px - 1.5, '#fff', 'right');
}

export function persiana(c: C, s: Sitio, cuanto: number) {
  if (cuanto <= 0.01) return;
  const [a, b] = s.almacen; const y = s.h * 0.14; const alto = (s.suelo - y) * cuanto;
  c.fillStyle = '#7d8898'; c.fillRect(a, y, b - a, alto);
  c.strokeStyle = '#5b6474'; c.lineWidth = 1.5;
  for (let i = 9; i < alto; i += 9) { c.beginPath(); c.moveTo(a, y + i); c.lineTo(b, y + i); c.stroke(); }
  c.strokeStyle = '#17346b'; c.lineWidth = 3; c.strokeRect(a, y, b - a, alto);
}

export function etiqueta(c: C, t: string, x: number, y: number, px = 12.5) {
  c.font = `700 ${px}px 'Atkinson Hyperlegible Next Variable', sans-serif`;
  const an = c.measureText(t).width + 10;
  c.fillStyle = '#a8512b'; c.fillRect(x - an / 2, y - px, an, px + 6);
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(t, x, y + 1);
}
