-- СХЕМА ОБЩЕГО СПИСКА ЖЕЛАНИЙ
-- Вставь ВЕСЬ этот файл в Supabase -> SQL Editor -> New query -> Run.
-- Включи Anonymous Sign-Ins: Authentication -> Providers (или Sign In / Providers) -> Anonymous.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.wishlist_rooms (
  id uuid primary key default gen_random_uuid(),
  invite_code text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.wishlist_members (
  room_id uuid not null references public.wishlist_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.wishlist_rooms(id) on delete cascade,
  text text not null check (char_length(trim(text)) between 1 and 500),
  done boolean not null default false,
  url text,
  created_at timestamptz not null default now()
);

-- Keep this bootstrap script safe to re-run against an existing installation.
alter table public.wishlist_items add column if not exists url text;

do $
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'wishlist_items_url_http_check'
      and conrelid = 'public.wishlist_items'::regclass
  ) then
    alter table public.wishlist_items
      add constraint wishlist_items_url_http_check
      check (
        url is null or (
          char_length(url) <= 2048
          and url ~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?
alter table public.wishlist_members enable row level security;
alter table public.wishlist_items enable row level security;

-- Пользователь может видеть только собственную запись об участии.
-- Это необходимо, чтобы остальные RLS-проверки могли подтвердить членство.
drop policy if exists "Users can read own membership" on public.wishlist_members;
create policy "Users can read own membership"
on public.wishlist_members for select to authenticated
using (user_id = (select auth.uid()));

-- Клиент может видеть только список, участником которого является.
drop policy if exists "Members can read their rooms" on public.wishlist_rooms;
create policy "Members can read their rooms"
on public.wishlist_rooms for select to authenticated
using (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_rooms.id and m.user_id = (select auth.uid())
  )
);

drop policy if exists "Members can read room items" on public.wishlist_items;
create policy "Members can read room items"
on public.wishlist_items for select to authenticated
using (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
);

drop policy if exists "Members can add room items" on public.wishlist_items;
create policy "Members can add room items"
on public.wishlist_items for insert to authenticated
with check (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
);

drop policy if exists "Members can update room items" on public.wishlist_items;
create policy "Members can update room items"
on public.wishlist_items for update to authenticated
using (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
);

drop policy if exists "Members can delete room items" on public.wishlist_items;
create policy "Members can delete room items"
on public.wishlist_items for delete to authenticated
using (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
);

-- Создание списка: текущий пользователь автоматически становится первым участником.
create or replace function public.create_wishlist_room()
returns table(room_id uuid, invite_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_room_id uuid;
  new_code text;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Сначала войдите в приложение';
  end if;

  loop
    new_code := upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 10));
    exit when not exists (
      select 1 from public.wishlist_rooms r where r.invite_code = new_code
    );
  end loop;

  insert into public.wishlist_rooms (invite_code, created_by)
  values (new_code, current_user_id)
  returning id into new_room_id;

  insert into public.wishlist_members (room_id, user_id)
  values (new_room_id, current_user_id);

  return query select new_room_id, new_code;
end;
$$;

-- Вступление по коду. В одном списке максимум два участника.
create or replace function public.join_wishlist_room(p_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.wishlist_rooms%rowtype;
  current_user_id uuid := auth.uid();
  current_telegram_id bigint;
  member_count integer;
begin
  if current_user_id is null then
    raise exception 'Сначала войдите в приложение';
  end if;

  select telegram_id into current_telegram_id
  from public.wishlist_device_identities
  where user_id = current_user_id;

  select * into target_room
  from public.wishlist_rooms
  where invite_code = upper(trim(p_invite_code))
  for update;

  if target_room.id is null then
    raise exception 'Неверный код приглашения';
  end if;

  if exists (
    select 1 from public.wishlist_members
    where room_id = target_room.id and user_id = current_user_id
  ) then
    return target_room.id;
  end if;

  if current_telegram_id is not null and exists (
    select 1
    from public.wishlist_members m
    left join public.wishlist_profiles p on p.user_id = m.user_id
    left join public.wishlist_device_identities d on d.user_id = m.user_id
    where m.room_id = target_room.id
      and coalesce(d.telegram_id, p.telegram_id) = current_telegram_id
  ) then
    insert into public.wishlist_members (room_id, user_id)
    values (target_room.id, current_user_id)
    on conflict (room_id, user_id) do nothing;
    return target_room.id;
  end if;

  select count(distinct coalesce(d.telegram_id::text, p.telegram_id::text, 'uid:' || m.user_id::text))
    into member_count
  from public.wishlist_members m
  left join public.wishlist_profiles p on p.user_id = m.user_id
  left join public.wishlist_device_identities d on d.user_id = m.user_id
  where m.room_id = target_room.id;

  if member_count >= 2 then
    raise exception 'В этом списке уже два участника';
  end if;

  insert into public.wishlist_members (room_id, user_id)
  values (target_room.id, current_user_id);

  return target_room.id;
end;
$$;

revoke all on function public.create_wishlist_room() from public;
revoke all on function public.join_wishlist_room(text) from public;
grant execute on function public.create_wishlist_room() to authenticated;
grant execute on function public.join_wishlist_room(text) to authenticated;

grant select on public.wishlist_rooms to authenticated;
grant select on public.wishlist_members to authenticated;
-- Edge Function needs these server-only privileges to mirror a verified Telegram member
-- onto an additional device. Authenticated clients still cannot insert membership rows.
grant select, insert on public.wishlist_members to service_role;
grant select, insert, update, delete on public.wishlist_items to authenticated;

-- Включаем Realtime для таблицы желаний (если она ещё не добавлена).
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'wishlist_items'
  ) then
    alter publication supabase_realtime add table public.wishlist_items;
  end if;
end $$;

-- Telegram-профили участников. Доступ только через Edge Function с service key.
create table if not exists public.wishlist_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telegram_id bigint not null unique,
  chat_id bigint not null,
  display_name text not null,
  username text,
  photo_url text,
  updated_at timestamptz not null default now()
);

alter table public.wishlist_profiles enable row level security;
revoke all on table public.wishlist_profiles from anon, authenticated;
grant all on table public.wishlist_profiles to service_role;
create index if not exists wishlist_profiles_telegram_id_idx
  on public.wishlist_profiles (telegram_id);

-- Связь анонимных Supabase-сессий с проверенным Telegram-аккаунтом.
-- Таблица недоступна клиенту напрямую; запись выполняет только Edge Function.
create table if not exists public.wishlist_device_identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telegram_id bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.wishlist_device_identities enable row level security;
revoke all on table public.wishlist_device_identities from anon, authenticated;
grant all on table public.wishlist_device_identities to service_role;

create index if not exists wishlist_device_identities_telegram_id_idx
  on public.wishlist_device_identities (telegram_id);

        )
      );
  end if;
end
$;

alter table public.wishlist_rooms enable row level security;
alter table public.wishlist_members enable row level security;
alter table public.wishlist_items enable row level security;

-- Пользователь может видеть только собственную запись об участии.
-- Это необходимо, чтобы остальные RLS-проверки могли подтвердить членство.
drop policy if exists "Users can read own membership" on public.wishlist_members;
create policy "Users can read own membership"
on public.wishlist_members for select to authenticated
using (user_id = (select auth.uid()));

-- Клиент может видеть только список, участником которого является.
drop policy if exists "Members can read their rooms" on public.wishlist_rooms;
create policy "Members can read their rooms"
on public.wishlist_rooms for select to authenticated
using (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_rooms.id and m.user_id = (select auth.uid())
  )
);

drop policy if exists "Members can read room items" on public.wishlist_items;
create policy "Members can read room items"
on public.wishlist_items for select to authenticated
using (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
);

drop policy if exists "Members can add room items" on public.wishlist_items;
create policy "Members can add room items"
on public.wishlist_items for insert to authenticated
with check (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
);

drop policy if exists "Members can update room items" on public.wishlist_items;
create policy "Members can update room items"
on public.wishlist_items for update to authenticated
using (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
);

drop policy if exists "Members can delete room items" on public.wishlist_items;
create policy "Members can delete room items"
on public.wishlist_items for delete to authenticated
using (
  exists (
    select 1 from public.wishlist_members m
    where m.room_id = wishlist_items.room_id and m.user_id = (select auth.uid())
  )
);

-- Создание списка: текущий пользователь автоматически становится первым участником.
create or replace function public.create_wishlist_room()
returns table(room_id uuid, invite_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_room_id uuid;
  new_code text;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Сначала войдите в приложение';
  end if;

  loop
    new_code := upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 10));
    exit when not exists (
      select 1 from public.wishlist_rooms r where r.invite_code = new_code
    );
  end loop;

  insert into public.wishlist_rooms (invite_code, created_by)
  values (new_code, current_user_id)
  returning id into new_room_id;

  insert into public.wishlist_members (room_id, user_id)
  values (new_room_id, current_user_id);

  return query select new_room_id, new_code;
end;
$$;

-- Вступление по коду. В одном списке максимум два участника.
create or replace function public.join_wishlist_room(p_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.wishlist_rooms%rowtype;
  current_user_id uuid := auth.uid();
  current_telegram_id bigint;
  member_count integer;
begin
  if current_user_id is null then
    raise exception 'Сначала войдите в приложение';
  end if;

  select telegram_id into current_telegram_id
  from public.wishlist_device_identities
  where user_id = current_user_id;

  select * into target_room
  from public.wishlist_rooms
  where invite_code = upper(trim(p_invite_code))
  for update;

  if target_room.id is null then
    raise exception 'Неверный код приглашения';
  end if;

  if exists (
    select 1 from public.wishlist_members
    where room_id = target_room.id and user_id = current_user_id
  ) then
    return target_room.id;
  end if;

  if current_telegram_id is not null and exists (
    select 1
    from public.wishlist_members m
    left join public.wishlist_profiles p on p.user_id = m.user_id
    left join public.wishlist_device_identities d on d.user_id = m.user_id
    where m.room_id = target_room.id
      and coalesce(d.telegram_id, p.telegram_id) = current_telegram_id
  ) then
    insert into public.wishlist_members (room_id, user_id)
    values (target_room.id, current_user_id)
    on conflict (room_id, user_id) do nothing;
    return target_room.id;
  end if;

  select count(distinct coalesce(d.telegram_id::text, p.telegram_id::text, 'uid:' || m.user_id::text))
    into member_count
  from public.wishlist_members m
  left join public.wishlist_profiles p on p.user_id = m.user_id
  left join public.wishlist_device_identities d on d.user_id = m.user_id
  where m.room_id = target_room.id;

  if member_count >= 2 then
    raise exception 'В этом списке уже два участника';
  end if;

  insert into public.wishlist_members (room_id, user_id)
  values (target_room.id, current_user_id);

  return target_room.id;
end;
$$;

revoke all on function public.create_wishlist_room() from public;
revoke all on function public.join_wishlist_room(text) from public;
grant execute on function public.create_wishlist_room() to authenticated;
grant execute on function public.join_wishlist_room(text) to authenticated;

grant select on public.wishlist_rooms to authenticated;
grant select on public.wishlist_members to authenticated;
-- Edge Function needs these server-only privileges to mirror a verified Telegram member
-- onto an additional device. Authenticated clients still cannot insert membership rows.
grant select, insert on public.wishlist_members to service_role;
grant select, insert, update, delete on public.wishlist_items to authenticated;

-- Включаем Realtime для таблицы желаний (если она ещё не добавлена).
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'wishlist_items'
  ) then
    alter publication supabase_realtime add table public.wishlist_items;
  end if;
end $$;

-- Telegram-профили участников. Доступ только через Edge Function с service key.
create table if not exists public.wishlist_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telegram_id bigint not null unique,
  chat_id bigint not null,
  display_name text not null,
  username text,
  photo_url text,
  updated_at timestamptz not null default now()
);

alter table public.wishlist_profiles enable row level security;
revoke all on table public.wishlist_profiles from anon, authenticated;
grant all on table public.wishlist_profiles to service_role;
create index if not exists wishlist_profiles_telegram_id_idx
  on public.wishlist_profiles (telegram_id);

-- Связь анонимных Supabase-сессий с проверенным Telegram-аккаунтом.
-- Таблица недоступна клиенту напрямую; запись выполняет только Edge Function.
create table if not exists public.wishlist_device_identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telegram_id bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.wishlist_device_identities enable row level security;
revoke all on table public.wishlist_device_identities from anon, authenticated;
grant all on table public.wishlist_device_identities to service_role;

create index if not exists wishlist_device_identities_telegram_id_idx
  on public.wishlist_device_identities (telegram_id);
