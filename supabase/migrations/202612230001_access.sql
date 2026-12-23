-- Deploy only after testing against the target Supabase project.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists alliance_private;
revoke all on schema alliance_private from public, anon, authenticated;

create table alliance_private.roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('member', 'council', 'admin'))
);

create table alliance_private.member_password (
  singleton boolean primary key default true check (singleton),
  password_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz
);

create table alliance_private.member_grants (
  user_id uuid primary key references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);

revoke all on all tables in schema alliance_private from public, anon, authenticated;

create function alliance_private.staff_role()
returns text language sql stable security definer set search_path = ''
as $$
  select r.role
  from alliance_private.roles r
  where r.user_id = (select auth.uid())
    and exists (
      select 1 from auth.identities i
      where i.user_id = r.user_id and i.provider = 'discord'
    )
$$;
revoke all on function alliance_private.staff_role() from public, anon, authenticated;

create function alliance_private.can_read_member_data()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((select alliance_private.staff_role()) in ('admin', 'council'), false)
    or exists (
      select 1 from alliance_private.member_grants g
      where g.user_id = (select auth.uid()) and g.expires_at > now()
    )
$$;
revoke all on function alliance_private.can_read_member_data() from public, anon;
grant usage on schema alliance_private to authenticated;
grant execute on function alliance_private.can_read_member_data() to authenticated;
grant execute on function alliance_private.staff_role() to authenticated;

create function public.alliance_role()
returns text language sql stable security definer set search_path = ''
as $$
  select case
    when (select alliance_private.staff_role()) in ('admin', 'council')
      then (select alliance_private.staff_role())
    when (select alliance_private.can_read_member_data()) then 'member'
    else null
  end
$$;
revoke all on function public.alliance_role() from public, anon;
grant execute on function public.alliance_role() to authenticated;

create function public.unlock_alliance(candidate text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  settings alliance_private.member_password%rowtype;
begin
  if auth.uid() is null or candidate is null or octet_length(candidate) > 72 then
    return false;
  end if;
  select * into settings from alliance_private.member_password where singleton for update;
  if not found or settings.locked_until > now() then
    return false;
  end if;
  if extensions.crypt(candidate, settings.password_hash) <> settings.password_hash then
    update alliance_private.member_password
    set failed_attempts = case when failed_attempts + 1 >= 8 then 0 else failed_attempts + 1 end,
        locked_until = case when failed_attempts + 1 >= 8 then now() + interval '15 minutes' else null end
    where singleton;
    return false;
  end if;
  update alliance_private.member_password set failed_attempts = 0, locked_until = null where singleton;
  insert into alliance_private.member_grants (user_id, expires_at)
  values (auth.uid(), now() + interval '7 days')
  on conflict (user_id) do update set expires_at = excluded.expires_at;
  return true;
end
$$;
revoke all on function public.unlock_alliance(text) from public, anon;
grant execute on function public.unlock_alliance(text) to authenticated;

create function public.change_alliance_password(new_password text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if (select alliance_private.staff_role()) is distinct from 'admin' then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if new_password is null or char_length(new_password) < 16 or octet_length(new_password) > 72 then
    raise exception 'Password must be at least 16 characters and at most 72 bytes';
  end if;
  insert into alliance_private.member_password (singleton, password_hash)
  values (true, extensions.crypt(new_password, extensions.gen_salt('bf', 12)))
  on conflict (singleton) do update
    set password_hash = excluded.password_hash, failed_attempts = 0, locked_until = null;
  delete from alliance_private.member_grants;
end
$$;
revoke all on function public.change_alliance_password(text) from public, anon;
grant execute on function public.change_alliance_password(text) to authenticated;

create function public.set_alliance_role(target_user_id uuid, new_role text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor_role text;
  previous_role text;
begin
  perform pg_catalog.pg_advisory_xact_lock(172501);
  actor_role := alliance_private.staff_role();
  if actor_role is null or actor_role not in ('admin', 'council')
     or new_role is null or new_role not in ('member', 'council', 'admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select role into previous_role from alliance_private.roles where user_id = target_user_id;
  if actor_role <> 'admin' and (new_role = 'admin' or previous_role = 'admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if previous_role = 'admin' and new_role <> 'admin'
     and (select count(*) from alliance_private.roles where role = 'admin') <= 1 then
    raise exception 'Cannot remove the last admin';
  end if;
  if not exists (select 1 from auth.identities where user_id = target_user_id and provider = 'discord') then
    raise exception 'Target must sign in with Discord first';
  end if;
  insert into alliance_private.roles (user_id, role) values (target_user_id, new_role)
  on conflict (user_id) do update set role = excluded.role;
end
$$;
revoke all on function public.set_alliance_role(uuid, text) from public, anon;
grant execute on function public.set_alliance_role(uuid, text) to authenticated;

create table public.alliance_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  starts_at timestamptz not null,
  details text not null default ''
);
alter table public.alliance_events enable row level security;
revoke all on public.alliance_events from public, anon, authenticated;
grant select, insert, update, delete on public.alliance_events to authenticated;
create policy events_read on public.alliance_events for select to authenticated
  using ((select alliance_private.can_read_member_data()));
create policy events_insert on public.alliance_events for insert to authenticated
  with check ((select alliance_private.staff_role()) in ('council', 'admin'));
create policy events_update on public.alliance_events for update to authenticated
  using ((select alliance_private.staff_role()) in ('council', 'admin'))
  with check ((select alliance_private.staff_role()) in ('council', 'admin'));
create policy events_delete on public.alliance_events for delete to authenticated
  using ((select alliance_private.staff_role()) in ('council', 'admin'));

create table public.alliance_planning (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  content text not null default ''
);
alter table public.alliance_planning enable row level security;
revoke all on public.alliance_planning from public, anon, authenticated;
grant select, insert, update, delete on public.alliance_planning to authenticated;
create policy planning_read on public.alliance_planning for select to authenticated
  using ((select alliance_private.staff_role()) in ('council', 'admin'));
create policy planning_insert on public.alliance_planning for insert to authenticated
  with check ((select alliance_private.staff_role()) in ('council', 'admin'));
create policy planning_update on public.alliance_planning for update to authenticated
  using ((select alliance_private.staff_role()) in ('council', 'admin'))
  with check ((select alliance_private.staff_role()) in ('council', 'admin'));
create policy planning_delete on public.alliance_planning for delete to authenticated
  using ((select alliance_private.staff_role()) in ('council', 'admin'));

create table public.alliance_roster (
  id text primary key check (length(id) > 0),
  governor_name text not null,
  role text,
  town_center_level integer,
  power bigint,
  kills bigint,
  troops jsonb not null default '{}'::jsonb,
  coordinates jsonb,
  source text not null,
  age_seconds integer,
  synced_at timestamptz not null default now()
);

create table public.alliance_hive_entities (
  id text primary key check (length(id) > 0),
  entity_type text not null,
  x integer not null,
  y integer not null,
  synced_at timestamptz not null default now()
);

create table public.alliance_hive_assignments (
  player_id text primary key check (length(player_id) > 0),
  governor_name text not null,
  assigned_x integer not null,
  assigned_y integer not null,
  notes text not null default '',
  updated_at timestamptz not null default now()
);

create table public.alliance_records (
  id uuid primary key default gen_random_uuid(),
  record_date date not null,
  trap text not null,
  podium integer,
  governor_name text not null,
  damage bigint not null check (damage >= 0),
  details text not null default ''
);

create table public.alliance_player_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  player_id text not null unique references public.alliance_roster(id) on delete cascade,
  linked_at timestamptz not null default now()
);

alter table public.alliance_roster enable row level security;
alter table public.alliance_hive_entities enable row level security;
alter table public.alliance_hive_assignments enable row level security;
alter table public.alliance_records enable row level security;
alter table public.alliance_player_links enable row level security;

revoke all on public.alliance_roster, public.alliance_hive_entities,
  public.alliance_hive_assignments, public.alliance_records
  from public, anon, authenticated;
grant select on public.alliance_roster, public.alliance_hive_entities,
  public.alliance_hive_assignments, public.alliance_records to authenticated;
grant all on public.alliance_roster, public.alliance_hive_entities,
  public.alliance_hive_assignments, public.alliance_records to service_role;
revoke all on public.alliance_player_links from public, anon, authenticated;
grant select, insert, update, delete on public.alliance_player_links to authenticated;
grant all on public.alliance_player_links to service_role;

create policy roster_read on public.alliance_roster for select to authenticated
  using ((select alliance_private.can_read_member_data()));
create policy hive_entities_read on public.alliance_hive_entities for select to authenticated
  using ((select alliance_private.can_read_member_data()));
create policy hive_assignments_read on public.alliance_hive_assignments for select to authenticated
  using ((select alliance_private.can_read_member_data()));
create policy records_read on public.alliance_records for select to authenticated
  using ((select alliance_private.can_read_member_data()));
create policy player_links_read on public.alliance_player_links for select to authenticated
  using (
    (select alliance_private.can_read_member_data())
    and (
      user_id = (select auth.uid())
      or (select alliance_private.staff_role()) in ('council', 'admin')
    )
  );
create policy player_links_insert on public.alliance_player_links for insert to authenticated
  with check ((select alliance_private.staff_role()) in ('council', 'admin'));
create policy player_links_update on public.alliance_player_links for update to authenticated
  using ((select alliance_private.staff_role()) in ('council', 'admin'))
  with check ((select alliance_private.staff_role()) in ('council', 'admin'));
create policy player_links_delete on public.alliance_player_links for delete to authenticated
  using ((select alliance_private.staff_role()) in ('council', 'admin'));
