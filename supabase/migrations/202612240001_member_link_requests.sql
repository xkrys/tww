create table alliance_private.player_link_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  player_id text not null references public.alliance_roster(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'rejected', 'approved')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table alliance_private.player_link_requests enable row level security;
revoke all on alliance_private.player_link_requests from public, anon, authenticated;

drop policy player_links_insert on public.alliance_player_links;
create policy player_links_insert on public.alliance_player_links for insert to authenticated
  with check (
    (select alliance_private.staff_role()) in ('council', 'admin')
    and user_id <> (select auth.uid())
  );
drop policy player_links_update on public.alliance_player_links;
create policy player_links_update on public.alliance_player_links for update to authenticated
  using (
    (select alliance_private.staff_role()) in ('council', 'admin')
    and user_id <> (select auth.uid())
  )
  with check (
    (select alliance_private.staff_role()) in ('council', 'admin')
    and user_id <> (select auth.uid())
  );

create function public.my_player_link_request()
returns table (player_id text, status text)
language sql stable security definer set search_path = ''
as $$
  select r.player_id, r.status
  from alliance_private.player_link_requests r
  where r.user_id = (select auth.uid())
    and (select alliance_private.can_read_member_data())
$$;
revoke all on function public.my_player_link_request() from public, anon;
grant execute on function public.my_player_link_request() to authenticated;

create function public.request_player_link(target_player_id text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  requester uuid := auth.uid();
begin
  if requester is null or not (select alliance_private.can_read_member_data()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(requester::text, 0));
  if exists (select 1 from public.alliance_player_links l where l.user_id = requester) then
    raise exception 'This account is already linked';
  end if;
  if not exists (select 1 from public.alliance_roster r where r.id = target_player_id) then
    raise exception 'Member not found';
  end if;
  if exists (select 1 from public.alliance_player_links l where l.player_id = target_player_id) then
    raise exception 'This member is already linked';
  end if;
  insert into alliance_private.player_link_requests (user_id, player_id)
  values (requester, target_player_id)
  on conflict (user_id) do update
    set player_id = excluded.player_id, status = 'pending', requested_at = now(), reviewed_at = null;
end
$$;
revoke all on function public.request_player_link(text) from public, anon;
grant execute on function public.request_player_link(text) to authenticated;

create function public.pending_player_link_requests()
returns table (user_id uuid, player_id text, governor_name text, discord_id text, discord_name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select alliance_private.staff_role()) not in ('council', 'admin')
     or (select alliance_private.staff_role()) is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return query
    select r.user_id, r.player_id, p.governor_name, i.provider_id,
           coalesce(i.identity_data ->> 'name', i.identity_data ->> 'full_name', '')
    from alliance_private.player_link_requests r
    join public.alliance_roster p on p.id = r.player_id
    join auth.identities i on i.user_id = r.user_id and i.provider = 'discord'
    where r.status = 'pending'
    order by r.requested_at, r.user_id;
end
$$;
revoke all on function public.pending_player_link_requests() from public, anon;
grant execute on function public.pending_player_link_requests() to authenticated;

create function public.review_player_link_request(target_user_id uuid, expected_player_id text, approve boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  request_row alliance_private.player_link_requests%rowtype;
begin
  if (select alliance_private.staff_role()) not in ('council', 'admin')
     or (select alliance_private.staff_role()) is null or approve is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if approve and target_user_id = (select auth.uid()) then
    raise exception 'Another council member must approve your request' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_user_id::text, 0));
  select * into request_row from alliance_private.player_link_requests
  where user_id = target_user_id and status = 'pending' for update;
  if not found then
    raise exception 'Pending request not found';
  end if;
  if request_row.player_id is distinct from expected_player_id then
    raise exception 'Request changed; refresh before reviewing';
  end if;
  if approve then
    if not exists (
      select 1 from alliance_private.roles r
      join auth.identities i on i.user_id = r.user_id and i.provider = 'discord'
      where r.user_id = target_user_id and r.role in ('member', 'council', 'admin')
    ) then
      raise exception 'Requester no longer has alliance access';
    end if;
    insert into public.alliance_player_links (user_id, player_id)
    values (target_user_id, request_row.player_id);
  end if;
  update alliance_private.player_link_requests
  set status = case when approve then 'approved' else 'rejected' end, reviewed_at = now()
  where user_id = target_user_id;
end
$$;
revoke all on function public.review_player_link_request(uuid, text, boolean) from public, anon;
grant execute on function public.review_player_link_request(uuid, text, boolean) to authenticated;
