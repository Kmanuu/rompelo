# Rómpelo

Una tienda web manda sus pedidos a un ERP. Apágalo, repite los avisos, mata el servidor, y mira qué integración pierde pedidos y cuál no.

**[Juégalo aquí](https://kmanuu.github.io/rompelo/)**

![Arriba, los pedidos rotos en el suelo. Abajo, los mismos pedidos esperando en la balda](docs/demo.png)

Vengo de La Rambla, un pueblo de alfareros. Por eso cada pedido es un botijo, y si la integración falla, se rompe.

La página no es una animación: ejecuta el mismo motor que el servidor, con un reloj acelerado.

## El problema

Conectar una tienda con un ERP es fácil mientras todo va bien. Luego el ERP se cae, contesta tarde, la tienda manda el mismo aviso dos veces o el servidor se reinicia a mitad. Entonces hay pedidos que no llegan y otros que llegan dos veces, y alguien lo descubre semanas después cuadrando a mano.

## Cómo aguanta

| Pieza | Qué hace | Si la quitas (300 noches simuladas) |
|---|---|---|
| **Bandeja** | Guarda el pedido antes de contestar a la tienda. Enviarlo viene después | |
| **Clave** | Cada pedido va al ERP con su identificador, así que repetirlo no lo duplica | 1.423 repetidos |
| **Reintentos** | Esperas que se doblan, hasta un minuto, con algo de azar | 1.913 perdidos |
| **Conciliación** | Cada minuto repasa la tienda y recoge los avisos que nunca llegaron | 1.264 perdidos |
| **Turno con caducidad** | Si un servidor muere con un pedido en la mano, otro lo recoge | 38 atascados |
| **Cuarentena** | Lo que está mal hecho se aparta para que lo mire una persona | 826 dando vueltas |
| **Cortacircuitos** | Deja de llamar a un ERP que ya está caído | Ningún pedido, pero 11.050 llamadas inútiles en vez de 1.672 |

La última fila me sorprendió. Pensaba que el cortacircuitos salvaba pedidos, y solo ahorra llamadas.

Lo difícil no es que el ERP falle, sino que **no conteste**: puede que haya apuntado el pedido y puede que no. No hay forma de saberlo desde fuera. Por eso la clave importa más que los reintentos.

## Cómo sé que funciona

**Noches simuladas.** `src/sim` mete averías al azar durante diez minutos y comprueba que al final cada pedido está en el ERP una vez y al céntimo. Todo sale de una semilla, así que una noche que falla se puede repetir exacta.

En 10.000 noches, con 661.632 pedidos:

| | Perdidos | Repetidos |
|---|---|---|
| Hecha deprisa (tres intentos y ya) | 130.220 | 113.755 |
| Este motor | 0 | 0 |

Son averías exageradas a propósito. Una integración sencilla no falla tanto en un día normal.

**Procesos de verdad.** `npm run sabotaje` levanta dos servidores contra PostgreSQL y los mata con `kill -9` mientras entran 200 pedidos, corta conexiones con la base de datos y usa un ERP que apunta pedidos sin contestar. En la última pasada hubo 12 muertes y 52 avisos perdidos; llegaron los 184 pedidos buenos, una vez cada uno, y los 16 malos quedaron apartados.

**Odoo 18.** La misma prueba acabando en un Odoo Community en local, al que también maté dos veces a mitad. Odoo no tiene cabecera de idempotencia, así que la clave son sus identificadores externos, que son únicos en su base de datos. Las líneas también llevan el suyo: sin él, un reintento a la vez que el original no duplicaría el pedido, pero sí lo que lleva dentro.

## Lo que no hace

- Solo crea pedidos. No trata cambios, cancelaciones ni devoluciones.
- Necesita un ERP que reconozca una clave. Con uno que no pueda, hay que buscar antes de crear, y queda un hueco pequeño para duplicar.
- Si un pedido hace fallar siempre al ERP y no llega ningún otro, no se aparta: sin nada con qué comparar no se sabe si falla el pedido o el ERP. Sigue reintentando una vez por minuto. Lo descubrió el simulador.
- No lo ha usado ninguna empresa. Está probado en local.

## Por dentro

```
tienda ──aviso firmado──▶ servidor ──▶ bandeja (PostgreSQL) ──▶ trabajador ──clave──▶ ERP
   ▲                                        ▲
   └──────────── conciliación ──────────────┘
```

| Carpeta | Qué hay |
|---|---|
| `src/motor` | El motor, sin dependencias. El reloj, la bandeja y el ERP se le pasan desde fuera |
| `src/sim` | El reloj falso, las averías y las noches |
| `src/servidor` | HTTP con avisos firmados (HMAC) y bandeja en PostgreSQL con `for update skip locked` |
| `src/odoo` | Conector con Odoo por JSON-RPC |
| `src/web` | El juego, dibujado en canvas |

```bash
npm install
npm run dev          # el juego
npm test             # motor, 200 noches y qué pasa al quitar cada pieza
npm run noches       # 3.000 noches

export DATABASE_URL=postgresql://usuario:clave@localhost:5432/rompelo   # una base vacía: las pruebas borran sus tablas
npm run test:postgres
npm run sabotaje     # con ODOO_URL, ODOO_BASE, ODOO_USUARIO y ODOO_CLAVE, contra Odoo

cp .env.example .env && npm run servidor
```

TypeScript, Node 22, PostgreSQL, Zod, Vite y Vitest. Desarrollado con ayuda de IA (Claude Code).
