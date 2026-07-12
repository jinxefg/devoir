-- Devoir — sync + pairing schema. Run once in the Supabase SQL editor
-- (Dashboard → SQL Editor → New query → paste → Run). Idempotent: safe to
-- re-paste top to bottom, nothing errors on a second run.
--
-- Two layers:
--   1. dv_sync — the family sync table (one row per devoir / kept entry /
--      repair, tombstoned deletes, server-stamped updated_at).
--   2. The shared Ledger — dv_names / dv_invites / dv_pairs, written ONLY
--      through security-definer RPCs (the tables carry no direct write
--      policies), so one-partner-per-person is enforced server-side and a
--      partner can only ever read what was explicitly shared.

create extension if not exists moddatetime schema extensions;
create extension if not exists pgcrypto schema extensions;

-- ── 1. Sync ──────────────────────────────────────────────────────────────────

create table if not exists public.dv_sync (
  user_id    uuid not null references auth.users (id) on delete cascade,
  collection text not null,
  id         text not null,
  data       jsonb,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, collection, id)
);

drop trigger if exists dv_sync_touch on public.dv_sync;
create trigger dv_sync_touch
  before update on public.dv_sync
  for each row execute function extensions.moddatetime(updated_at);

alter table public.dv_sync enable row level security;

drop policy if exists "own rows only" on public.dv_sync;
create policy "own rows only"
  on public.dv_sync
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── 2. Pairing ───────────────────────────────────────────────────────────────

create table if not exists public.dv_names (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name    text not null default ''
);
alter table public.dv_names enable row level security;
-- No policies on purpose: RPC-only.

create table if not exists public.dv_invites (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  code       text not null unique,
  created_at timestamptz not null default now()
);
alter table public.dv_invites enable row level security;

create table if not exists public.dv_pairs (
  a          uuid not null references auth.users (id) on delete cascade,
  b          uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  constraint dv_pairs_ordered check (a < b)
);
alter table public.dv_pairs enable row level security;

-- Who is this user paired with? (null when solo)
create or replace function public.dv_partner_of(uid uuid)
returns uuid
language sql
security definer
set search_path = public, extensions
stable
as $$
  select case when a = uid then b else a end
  from dv_pairs
  where a = uid or b = uid
  limit 1
$$;

-- Invite codes: 6 chars, no lookalikes (0/O, 1/I/L excluded).
create or replace function public.dv_mint_code()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text := '';
  bytes bytea := extensions.gen_random_bytes(6);
begin
  for i in 0..5 loop
    code := code || substr(alphabet, (get_byte(bytes, i) % 31) + 1, 1);
  end loop;
  return code;
end;
$$;

-- One-call snapshot for the Ledger tab.
create or replace function public.dv_status()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  partner uuid;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  partner := dv_partner_of(me);
  if partner is not null then
    return jsonb_build_object(
      'paired', true,
      'partner_name', coalesce((select name from dv_names where user_id = partner), ''),
      'since', (select created_at from dv_pairs where a = least(me, partner) and b = greatest(me, partner))
    );
  end if;
  return jsonb_build_object(
    'paired', false,
    'invite_code', (select code from dv_invites where user_id = me)
  );
end;
$$;

-- Mint (or return) my invite code. Refuses when already paired.
create or replace function public.dv_invite(my_name text default '')
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  existing text;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if dv_partner_of(me) is not null then
    raise exception 'already paired';
  end if;
  insert into dv_names (user_id, name) values (me, coalesce(my_name, ''))
    on conflict (user_id) do update set name = excluded.name where excluded.name <> '';
  select code into existing from dv_invites where user_id = me;
  if existing is not null then
    return existing;
  end if;
  loop
    begin
      insert into dv_invites (user_id, code) values (me, dv_mint_code());
      exit;
    exception when unique_violation then
      -- astronomically rare code collision — mint again
    end;
  end loop;
  return (select code from dv_invites where user_id = me);
end;
$$;

-- Redeem a partner's code. Returns their name.
create or replace function public.dv_join(invite_code text, my_name text default '')
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  owner uuid;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  select user_id into owner from dv_invites where code = upper(trim(invite_code));
  if owner is null then
    raise exception 'code not found';
  end if;
  if owner = me then
    raise exception 'that is your own code';
  end if;
  if dv_partner_of(me) is not null or dv_partner_of(owner) is not null then
    raise exception 'already paired';
  end if;
  insert into dv_names (user_id, name) values (me, coalesce(my_name, ''))
    on conflict (user_id) do update set name = excluded.name where excluded.name <> '';
  insert into dv_pairs (a, b) values (least(me, owner), greatest(me, owner));
  delete from dv_invites where user_id in (me, owner);
  return coalesce((select name from dv_names where user_id = owner), '');
end;
$$;

create or replace function public.dv_unpair()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  delete from dv_pairs where a = me or b = me;
end;
$$;

-- The partner's side of the Ledger: ONLY their shared, unretired devoirs,
-- plus the Kept entries belonging to those devoirs (newest 200). Nothing
-- else ever crosses the pair.
create or replace function public.dv_ledger()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  partner uuid;
  shared_devoirs jsonb;
  shared_kept jsonb;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  partner := dv_partner_of(me);
  if partner is null then
    return jsonb_build_object('paired', false, 'devoirs', '[]'::jsonb, 'kept', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(data order by data->>'createdAt' desc), '[]'::jsonb)
    into shared_devoirs
    from dv_sync
   where user_id = partner
     and collection = 'devoirs'
     and not deleted
     and (data->>'shared')::boolean
     and not coalesce((data->>'retired')::boolean, false);

  select coalesce(jsonb_agg(k), '[]'::jsonb) into shared_kept
    from (
      select s.data as k
        from dv_sync s
       where s.user_id = partner
         and s.collection = 'kept'
         and not s.deleted
         and s.data->>'devoirId' in (
           select d.id from dv_sync d
            where d.user_id = partner
              and d.collection = 'devoirs'
              and not d.deleted
              and (d.data->>'shared')::boolean
         )
       order by s.data->>'at' desc
       limit 200
    ) recent;

  return jsonb_build_object(
    'paired', true,
    'partner_name', coalesce((select name from dv_names where user_id = partner), ''),
    'devoirs', shared_devoirs,
    'kept', shared_kept
  );
end;
$$;

-- RPCs are for signed-in users only.
revoke execute on function public.dv_status() from public, anon;
revoke execute on function public.dv_invite(text) from public, anon;
revoke execute on function public.dv_join(text, text) from public, anon;
revoke execute on function public.dv_unpair() from public, anon;
revoke execute on function public.dv_ledger() from public, anon;
revoke execute on function public.dv_mint_code() from public, anon, authenticated;
revoke execute on function public.dv_partner_of(uuid) from public, anon, authenticated;
grant execute on function public.dv_status() to authenticated;
grant execute on function public.dv_invite(text) to authenticated;
grant execute on function public.dv_join(text, text) to authenticated;
grant execute on function public.dv_unpair() to authenticated;
grant execute on function public.dv_ledger() to authenticated;
