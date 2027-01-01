-- Villa del Norte — migración v2 (ADITIVA; revisar antes de ejecutar)
-- La base ya tiene profiles, shipments y el bucket privado shipment-photos.
-- Esta migración NO borra ni modifica esos objetos ni los datos existentes.
-- Modela una guía/ticket -> N cajas -> una salida para cajas seleccionadas.
-- Las altas y salidas se hacen con funciones transaccionales, no con escrituras
-- directas desde el cliente. Ejecutar únicamente en el proyecto correcto.

begin;

-- Catálogo de destinos administrable. Inicializamos los destinos acordados.
create table if not exists public.destinations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index if not exists destinations_name_ci_unique
  on public.destinations (lower(btrim(name)));
insert into public.destinations (name)
values ('Bermejo'), ('Tarija'), ('Camargo')
on conflict do nothing;

-- Un registro representa el ticket/guía física (p. ej. TJ-1506 B).
create table if not exists public.consignment_guides (
  id uuid primary key default gen_random_uuid(),
  guide_number text not null,
  sender_name text not null,
  receiver_name text not null,
  destination text not null,
  package_count integer not null check (package_count between 1 and 100),
  guide_photo_path text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists consignment_guides_number_ci_unique
  on public.consignment_guides (lower(btrim(guide_number)));
create index if not exists consignment_guides_created_at_idx
  on public.consignment_guides (created_at desc);
create index if not exists consignment_guides_destination_idx
  on public.consignment_guides (destination);

-- Una fila por caja física; foto individual opcional y/o foto del ticket compartida.
create table if not exists public.packages (
  id uuid primary key default gen_random_uuid(),
  guide_id uuid not null references public.consignment_guides(id) on delete cascade,
  package_number integer not null check (package_number between 1 and 100),
  package_photo_path text,
  dispatch_id uuid,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (guide_id, package_number)
);
create index if not exists packages_guide_idx
  on public.packages (guide_id, package_number);
create index if not exists packages_dispatch_idx
  on public.packages (dispatch_id);

-- Una salida agrupa las cajas que se cargan juntas para un único destino.
create table if not exists public.dispatches (
  id uuid primary key default gen_random_uuid(),
  destination text not null,
  fleet_number text not null,
  driver_name text not null,
  departed_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists dispatches_departed_at_idx
  on public.dispatches (departed_at desc);

-- Relación de caja con salida; se agrega tras crear ambas tablas para permitir re-ejecución.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'packages_dispatch_id_fkey'
      and conrelid = 'public.packages'::regclass
  ) then
    alter table public.packages
      add constraint packages_dispatch_id_fkey
      foreign key (dispatch_id) references public.dispatches(id) on delete set null;
  end if;
end;
$$;

create or replace function public.set_villa_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists consignment_guides_updated_at on public.consignment_guides;
create trigger consignment_guides_updated_at
  before update on public.consignment_guides
  for each row execute procedure public.set_villa_updated_at();

-- Crear guía y todas sus cajas en UNA transacción; no quedan altas parciales.
create or replace function public.create_consignment_guide(
  p_guide_number text,
  p_sender_name text,
  p_receiver_name text,
  p_destination text,
  p_package_count integer,
  p_guide_photo_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_guide_id uuid;
  v_destination text;
  v_package_number integer;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para registrar una encomienda.';
  end if;
  if nullif(btrim(p_guide_number), '') is null
     or nullif(btrim(p_sender_name), '') is null
     or nullif(btrim(p_receiver_name), '') is null then
    raise exception 'Guía, remitente y destinatario son obligatorios.';
  end if;
  if p_package_count is null or p_package_count < 1 or p_package_count > 100 then
    raise exception 'La cantidad de cajas debe estar entre 1 y 100.';
  end if;
  if nullif(btrim(p_guide_photo_path), '') is not null
     and split_part(btrim(p_guide_photo_path), '/', 1) <> auth.uid()::text then
    raise exception 'La foto debe estar en la carpeta privada de tu propia cuenta.';
  end if;

  select d.name into v_destination
  from public.destinations d
  where d.is_active and lower(btrim(d.name)) = lower(btrim(p_destination))
  limit 1;
  if v_destination is null then
    raise exception 'El destino no existe o está inactivo. Pide a administración que revise la lista.';
  end if;

  insert into public.consignment_guides (
    guide_number, sender_name, receiver_name, destination,
    package_count, guide_photo_path, created_by
  ) values (
    btrim(p_guide_number), btrim(p_sender_name), btrim(p_receiver_name), v_destination,
    p_package_count, nullif(btrim(p_guide_photo_path), ''), auth.uid()
  ) returning id into v_guide_id;

  for v_package_number in 1..p_package_count loop
    insert into public.packages (guide_id, package_number, created_by)
    values (v_guide_id, v_package_number, auth.uid());
  end loop;

  return v_guide_id;
end;
$$;

-- Registra camión/conductor y asigna todas las cajas seleccionadas
-- de un mismo destino en UNA transacción. No permite duplicadas, ya despachadas,
-- inexistentes ni cajas de destinos mezclados.
create or replace function public.dispatch_packages(
  p_package_ids uuid[],
  p_fleet_number text,
  p_driver_name text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_dispatch_id uuid;
  v_selected_count integer;
  v_found_count integer;
  v_unassigned_count integer;
  v_destination_count integer;
  v_destination text;
  v_updated_count integer;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para registrar una salida.';
  end if;
  if p_package_ids is null or cardinality(p_package_ids) < 1 or cardinality(p_package_ids) > 500 then
    raise exception 'Selecciona entre 1 y 500 cajas.';
  end if;
  if nullif(btrim(p_fleet_number), '') is null or nullif(btrim(p_driver_name), '') is null then
    raise exception 'Flota y conductor son obligatorios.';
  end if;

  select count(distinct selected.package_id)::integer
  into v_selected_count
  from unnest(p_package_ids) as selected(package_id);
  if v_selected_count <> cardinality(p_package_ids) then
    raise exception 'La selección contiene cajas repetidas.';
  end if;

  select
    count(*)::integer,
    count(*) filter (where p.dispatch_id is null)::integer,
    count(distinct lower(btrim(g.destination)))::integer,
    min(g.destination)
  into v_found_count, v_unassigned_count, v_destination_count, v_destination
  from public.packages p
  join public.consignment_guides g on g.id = p.guide_id
  where p.id = any(p_package_ids);

  if v_found_count <> cardinality(p_package_ids) then
    raise exception 'Una o más cajas ya no existen o no están disponibles.';
  end if;
  if v_unassigned_count <> v_found_count then
    raise exception 'Una o más cajas ya salieron de bodega.';
  end if;
  if v_destination_count <> 1 then
    raise exception 'Separa las cajas por destino antes de confirmar la salida.';
  end if;

  -- Bloquear seleccionadas para evitar dos salidas simultáneas de la misma caja.
  perform 1 from public.packages
  where id = any(p_package_ids) and dispatch_id is null
  for update;
  get diagnostics v_updated_count = row_count;
  if v_updated_count <> v_found_count then
    raise exception 'Otra operación acaba de despachar alguna caja; actualiza la lista.';
  end if;

  insert into public.dispatches (destination, fleet_number, driver_name, created_by)
  values (v_destination, btrim(p_fleet_number), btrim(p_driver_name), auth.uid())
  returning id into v_dispatch_id;

  update public.packages
  set dispatch_id = v_dispatch_id
  where id = any(p_package_ids) and dispatch_id is null;
  get diagnostics v_updated_count = row_count;
  if v_updated_count <> v_found_count then
    raise exception 'No se pudieron asignar todas las cajas; la salida se canceló.';
  end if;

  return v_dispatch_id;
end;
$$;

-- Todas las tablas nuevas quedan con RLS; no se exponen lecturas anónimas.
alter table public.destinations enable row level security;
alter table public.consignment_guides enable row level security;
alter table public.packages enable row level security;
alter table public.dispatches enable row level security;

revoke all on table public.destinations, public.consignment_guides,
  public.packages, public.dispatches from anon, authenticated;
grant select on table public.destinations, public.consignment_guides,
  public.packages, public.dispatches to authenticated;
-- El borrado de datos operativos queda solo para la persona administradora.
grant delete on table public.consignment_guides, public.packages to authenticated;

-- Destinos visibles a empleados; solo admin puede agregarlos o editarlos.
drop policy if exists "destinations_read_authenticated" on public.destinations;
create policy "destinations_read_authenticated" on public.destinations
  for select to authenticated using (is_active or public.is_villa_admin());
drop policy if exists "destinations_insert_admin" on public.destinations;
create policy "destinations_insert_admin" on public.destinations
  for insert to authenticated with check (public.is_villa_admin());
drop policy if exists "destinations_update_admin" on public.destinations;
create policy "destinations_update_admin" on public.destinations
  for update to authenticated using (public.is_villa_admin())
  with check (public.is_villa_admin());
drop policy if exists "destinations_delete_admin" on public.destinations;
create policy "destinations_delete_admin" on public.destinations
  for delete to authenticated using (public.is_villa_admin());

-- Personal autenticado ve las guías y cajas. Solo admin puede borrarlas.
drop policy if exists "guides_read_authenticated" on public.consignment_guides;
create policy "guides_read_authenticated" on public.consignment_guides
  for select to authenticated using ((select auth.uid()) is not null);
drop policy if exists "guides_delete_admin" on public.consignment_guides;
create policy "guides_delete_admin" on public.consignment_guides
  for delete to authenticated using (public.is_villa_admin());

drop policy if exists "packages_read_authenticated" on public.packages;
create policy "packages_read_authenticated" on public.packages
  for select to authenticated using ((select auth.uid()) is not null);
drop policy if exists "packages_delete_admin" on public.packages;
create policy "packages_delete_admin" on public.packages
  for delete to authenticated using (public.is_villa_admin());

drop policy if exists "dispatches_read_authenticated" on public.dispatches;
create policy "dispatches_read_authenticated" on public.dispatches
  for select to authenticated using ((select auth.uid()) is not null);

-- Las funciones definer son las únicas vías de alta y despacho desde el cliente.
revoke all on function public.create_consignment_guide(text, text, text, text, integer, text) from public, anon;
grant execute on function public.create_consignment_guide(text, text, text, text, integer, text) to authenticated;
revoke all on function public.dispatch_packages(uuid[], text, text) from public, anon;
grant execute on function public.dispatch_packages(uuid[], text, text) to authenticated;

commit;
