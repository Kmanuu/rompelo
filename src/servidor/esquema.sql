create table if not exists bandeja (
  ref               text primary key,
  pedido            jsonb       not null,
  estado            text        not null default 'pendiente' check (estado in ('pendiente', 'hecho', 'apartado')),
  intentos          int         not null default 0,
  fallos_solo_suyos int         not null default 0,
  siguiente         timestamptz not null default now(),
  turno             uuid,
  id_erp            text,
  error             text,
  creado            timestamptz not null default now(),
  check (estado <> 'hecho' or id_erp is not null)
);
create index if not exists bandeja_por_hacer on bandeja (intentos, siguiente) where estado = 'pendiente';

create table if not exists marca (
  unica boolean primary key default true check (unica),
  ms    bigint not null
);
