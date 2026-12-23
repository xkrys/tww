create or replace function alliance_private.staff_role()
returns text language sql stable security definer set search_path = ''
as $$
  select r.role
  from alliance_private.roles r
  where r.user_id = (select auth.uid())
    and (select auth.jwt() -> 'app_metadata' ->> 'provider') = 'discord'
    and exists (
      select 1 from auth.identities i
      where i.user_id = r.user_id and i.provider = 'discord'
    )
$$;

create or replace function alliance_private.can_read_member_data()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select alliance_private.staff_role()) in ('member', 'council', 'admin'),
    false
  )
$$;

drop function if exists public.unlock_alliance(text);
drop function if exists public.change_alliance_password(text);
