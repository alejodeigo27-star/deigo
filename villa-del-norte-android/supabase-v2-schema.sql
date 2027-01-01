-- Villa del Norte — schema v2 for one guide -> one or more physical packages
-- Run only after reviewing. Does not drop or alter the existing `shipments` table.
-- The private `shipment-photos` bucket and its existing RLS policies are kept.

create table if not exists public.consignment_guides (
  id uuid primary key default gen_random_uuid(),
  guide_number text not null,
  sender_name text not null,
  receiver_name text not null,
  destination text not null,
  package_count integer not null default 1 check (package_count between 1 and 100),
  guide_photo_path text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists consignment_guides_number_unique
  on public.consignment_guides (lower(btrim(guide_number)));
create index if not exists consignment_guides_created_at_idx
  on public.consignment_guides (created_at desc);
create index if not exists consignment_guides_destination_idx
  on public.consignment_guides (destination);

create table if not exists public.dispatches (
  id uuid primary key default gen_random_uuid(),
  fleet_number text not null,
  driver_name text not null,
  departed_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists dispatches_departed_at_idx
  on public.dispatches (departed_at desc);

create table if not exists public.packages (
  id uuid primary key default gen_random_uuid(),
  guide_id uuid not null references public.consignment_guides(id) on delete cascade,
  package_number integer not null check (package_number between 1 and 100),
  package_photo_path text,
  dispatch_id uuid references public.dispatches(id) on delete set null,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (guide_id, package_number)
);
create index if not exists packages_guide_idx on public.packages (guide_id, package_number);
create index if not exists packages_dispatch_idx on public.packages (dispatch_id);

-- Maintain updated_at for guide records.
create or replace function public.set_villa_updated_at()
returns trigger language plpgsql set search_path = public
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

alter table public.consignment_guides enable row level security;
alter table public.packages enable row level security;
alter table public.dispatches enable row level security;

grant select, insert, update, delete on public.consignment_guides to authenticated;
grant select, insert, update, delete on public.packages to authenticated;
grant select, insert, update, delete on public.dispatches to authenticated;

-- Guides: all logged-in staff can view/register/update; only admin can delete.
drop policy if exists "guides_read_authenticated" on public.consignment_guides;
create policy "guides_read_authenticated" on public.consignment_guides
  for select to authenticated using ((select auth.uid()) is not null);
drop policy if exists "guides_insert_authenticated" on public.consignment_guides;
create policy "guides_insert_authenticated" on public.consignment_guides
  for insert to authenticated with check (created_by = (select auth.uid()));
drop policy if exists "guides_update_authenticated" on public.consignment_guides;
create policy "guides_update_authenticated" on public.consignment_guides
  for update to authenticated using ((select auth.uid()) is not null)
  with check ((select auth.uid()) is not null);
drop policy if exists "guides_delete_admin" on public.consignment_guides;
create policy "guides_delete_admin" on public.consignment_guides
  for delete to authenticated using (public.is_villa_admin());

-- Packages: each physical box is independently selectable in the warehouse.
drop policy if exists "packages_read_authenticated" on public.packages;
create policy "packages_read_authenticated" on public.packages
  for select to authenticated using ((select auth.uid()) is not null);
drop policy if exists "packages_insert_authenticated" on public.packages;
create policy "packages_insert_authenticated" on public.packages
  for insert to authenticated with check (
    created_by = (select auth.uid())
    and exists (select 1 from public.consignment_guides g where g.id = guide_id)
  );
drop policy if exists "packages_update_authenticated" on public.packages;
create policy "packages_update_authenticated" on public.packages
  for update to authenticated using ((select auth.uid()) is not null)
  with check ((select auth.uid()) is not null);
drop policy if exists "packages_delete_admin" on public.packages;
create policy "packages_delete_admin" on public.packages
  for delete to authenticated using (public.is_villa_admin());

-- A dispatch is the departure event shared by the boxes loaded together.
drop policy if exists "dispatches_read_authenticated" on public.dispatches;
create policy "dispatches_read_authenticated" on public.dispatches
  for select to authenticated using ((select auth.uid()) is not null);
drop policy if exists "dispatches_insert_authenticated" on public.dispatches;
create policy "dispatches_insert_authenticated" on public.dispatches
  for insert to authenticated with check (created_by = (select auth.uid()));
drop policy if exists "dispatches_update_admin" on public.dispatches;
create policy "dispatches_update_admin" on public.dispatches
  for update to authenticated using (public.is_villa_admin())
  with check (public.is_villa_admin());
drop policy if exists "dispatches_delete_admin" on public.dispatches;
create policy "dispatches_delete_admin" on public.dispatches
  for delete to authenticated using (public.is_villa_admin());
