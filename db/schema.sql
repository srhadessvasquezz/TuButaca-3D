-- schema.sql — Base de datos de TuButaca 3D (Supabase / Postgres).
--
-- Qué crea:
--   1. Tabla `seats` con las 44,836 butacas del estadio.
--   2. Reglas de acceso (RLS): todos pueden leer, nadie escribe directo.
--   3. Funciones `reservar` y `confirmar`: la única forma de cambiar una butaca.
--   4. Publicación en Realtime para avisar cambios al instante.
--   5. Datos iniciales: ~75 % vendido, el resto libre.
--
-- Se puede correr completo en el editor SQL de Supabase. Es idempotente
-- en lo posible (borra y recrea la tabla).

-- 1. Tabla ----------------------------------------------------------------
drop table if exists public.seats cascade;

create table public.seats (
  id          int primary key,                 -- 1..44836, mismo orden que src/zonas.js
  zone        char(1) not null,                -- 'A'..'H'
  row         int not null,                    -- 0 = fila más cercana a la cancha
  col         int not null,
  status      text not null default 'libre'
              check (status in ('libre', 'apartado', 'vendido')),
  name        varchar(10)
              check (name is null or char_length(btrim(name)) between 1 and 10),
  device_id   text,                            -- huella (sha256) del dispositivo que la tiene
  held_until  timestamptz                      -- fin del apartado de 2 minutos
);

create index seats_zone_idx   on public.seats (zone);
create index seats_device_idx on public.seats (device_id);

-- 2. Reglas de acceso -----------------------------------------------------
-- Lectura pública. device_id guarda solo una huella sha256: verla no permite
-- hacerse pasar por otro dispositivo.
alter table public.seats enable row level security;

create policy "todos leen las butacas" on public.seats
  for select using (true);

revoke all on public.seats from anon, authenticated;
grant select on public.seats to anon, authenticated;

-- 3. Funciones de reserva -------------------------------------------------

-- reservar: aparta una butaca 2 minutos si está libre (o su apartado venció)
-- y si el dispositivo tiene menos de 2 butacas. Devuelve 'ok' o el motivo del error.
create or replace function public.reservar(p_id int, p_nombre text, p_device text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_tiene  int;
  v_huella text := encode(sha256(convert_to(coalesce(p_device, ''), 'UTF8')), 'hex');
begin
  if char_length(v_nombre) < 1 or char_length(v_nombre) > 10 then
    return 'nombre';
  end if;
  if coalesce(p_device, '') = '' then
    return 'dispositivo';
  end if;

  -- Bloquea al dispositivo para que dos toques simultáneos no superen el límite.
  perform pg_advisory_xact_lock(hashtext(v_huella));

  select count(*) into v_tiene
  from seats
  where device_id = v_huella
    and (status = 'vendido' or (status = 'apartado' and held_until > now()));

  if v_tiene >= 2 then
    return 'limite';
  end if;

  -- Toma la butaca solo si sigue libre o su apartado venció (operación atómica).
  update seats
     set status = 'apartado', name = v_nombre, device_id = v_huella,
         held_until = now() + interval '2 minutes'
   where id = p_id
     and (status = 'libre' or (status = 'apartado' and held_until <= now()));

  if not found then
    return 'ocupada';
  end if;
  return 'ok';
end;
$$;

-- confirmar: el mismo dispositivo convierte su apartado vigente en vendido.
create or replace function public.confirmar(p_id int, p_device text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  update seats
     set status = 'vendido', held_until = null
   where id = p_id
     and device_id = encode(sha256(convert_to(p_device, 'UTF8')), 'hex')
     and status = 'apartado'
     and held_until > now();

  if not found then
    return 'vencido';
  end if;
  return 'ok';
end;
$$;

-- mis_butacas: ids que tiene este dispositivo (para marcarlas como "mías").
create or replace function public.mis_butacas(p_device text)
returns setof int
language sql
security definer
set search_path = public
as $$
  select id from seats
  where device_id = encode(sha256(convert_to(p_device, 'UTF8')), 'hex')
    and (status = 'vendido' or (status = 'apartado' and held_until > now()));
$$;

revoke all on function public.reservar(int, text, text)  from public;
revoke all on function public.confirmar(int, text)       from public;
revoke all on function public.mis_butacas(text)          from public;
grant execute on function public.reservar(int, text, text) to anon, authenticated;
grant execute on function public.confirmar(int, text)      to anon, authenticated;
grant execute on function public.mis_butacas(text)         to anon, authenticated;

-- 4. Realtime -------------------------------------------------------------
alter publication supabase_realtime add table public.seats;

-- 5. Datos iniciales ------------------------------------------------------
-- Zonas en el mismo orden que src/zonas.js. 36 filas; la zona H tiene 4,372
-- butacas (última fila incompleta). ~75 % vendido con nombres de ejemplo.
with zonas(orden, zone, columnas, total) as (
  values (1,'E',200,7200),(2,'D',128,4608),(3,'C',170,6120),(4,'B',128,4608),
         (5,'A',200,7200),(6,'H',122,4372),(7,'G',170,6120),(8,'F',128,4608)
),
butacas as (
  select z.orden, z.zone, f.fila, c.col
  from zonas z
  cross join generate_series(0, 35) as f(fila)
  cross join lateral generate_series(0, z.columnas - 1) as c(col)
  where f.fila * z.columnas + c.col < z.total
),
numeradas as (
  select row_number() over (order by orden, fila, col)::int as id, zone, fila, col
  from butacas
)
insert into public.seats (id, zone, row, col, status, name)
select id, zone, fila, col,
       case when random() < 0.75 then 'vendido' else 'libre' end,
       null
from numeradas;

update public.seats
   set name = (array['Ana','Luis','Sofía','Carlos','Majo','Diego','Vale','Kevin','Gaby','Nelson'])[1 + (id % 10)]
 where status = 'vendido';

-- 6. Registro de visitantes (versión 2) ----------------------------------
-- El nombre se escribe una sola vez al entrar. La Edge Function `registrar`
-- (supabase/functions/registrar) lo valida y lo guarda aquí con la huella
-- del dispositivo. `reservar` ya no recibe nombre: lo toma de esta tabla.
create table if not exists public.visitantes (
  device_id text primary key,
  nombre varchar(10) not null check (char_length(btrim(nombre)) between 1 and 10),
  creado timestamptz not null default now()
);
alter table public.visitantes enable row level security;
revoke all on public.visitantes from anon, authenticated;

drop function if exists public.reservar(int, text, text);
create or replace function public.reservar(p_id int, p_device text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_huella text := encode(sha256(convert_to(coalesce(p_device, ''), 'UTF8')), 'hex');
  v_nombre text;
  v_tiene int;
begin
  if coalesce(p_device, '') = '' then return 'registro'; end if;
  select nombre into v_nombre from visitantes where device_id = v_huella;
  if v_nombre is null then return 'registro'; end if;
  perform pg_advisory_xact_lock(hashtext(v_huella));
  select count(*) into v_tiene from seats where device_id = v_huella
    and (status = 'vendido' or (status = 'apartado' and held_until > now()));
  if v_tiene >= 2 then return 'limite'; end if;
  update seats set status = 'apartado', name = v_nombre, device_id = v_huella,
         held_until = now() + interval '2 minutes'
   where id = p_id and (status = 'libre' or (status = 'apartado' and held_until <= now()));
  if not found then return 'ocupada'; end if;
  return 'ok';
end; $$;
revoke all on function public.reservar(int, text) from public;
grant execute on function public.reservar(int, text) to anon, authenticated;
