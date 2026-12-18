-- Etap 4: powiadomienia push.
--
-- Przepływ (logika w supabase/functions/_shared/notify/, funkcja notify co 15 min):
-- 1. Zdarzenia → notification_events. Zapisują je triggery (stan poprzedni ginie przy upsercie w sync_*,
--    więc zmianę łapiemy w chwili zapisu):
--    - act_published  – nowy akt DU (wysyłany dopiero po streszczeniu z process-queue, najwyżej 6 h później),
--    - process_new    – nowy projekt ustawy (BILL),
--    - process_step   – projekt przeszedł na dalszy krok paska (current_step),
--    - process_closed – projekt zamknięty bez publikacji (closed_kind),
--    - act_entry      – akt wchodzi jutro w życie (entry_into_force lub staged_entry_dates);
--                       tworzy je funkcja notify przez notify_enqueue_entry_events().
-- 2. Rozesłanie: dopasowanie do user_topics / user_watched_acts / user_watched_processes → notification_log
--    (unikalne user_id + event_key = jedno powiadomienie na zdarzenie na użytkownika).
-- 3. Wysyłka: oczekujące wpisy użytkownika → jeden push (zbiorczy, gdy zdarzeń jest kilka) → notification_pushes;
--    tickety Expo → push_tickets; potwierdzenia z DeviceNotRegistered usuwają token.
--
-- Triggery zamiast zmiany sync_process/sync_act: działają dla każdej ścieżki zapisu i nie duplikują
-- treści funkcji synchronizacji.

-- ---------------------------------------------------------------------------
-- Obserwowane projekty ustaw (odpowiednik user_watched_acts)
-- ---------------------------------------------------------------------------

create table public.user_watched_processes (
  user_id    uuid not null references auth.users (id) on delete cascade,
  term       int  not null,
  number     text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, term, number),
  foreign key (term, number) references public.processes (term, number) on delete cascade
);

create index user_watched_processes_process_idx on public.user_watched_processes (term, number);
create index user_watched_acts_eli_idx on public.user_watched_acts (eli);
create index user_topics_topic_idx on public.user_topics (topic_slug);

alter table public.user_watched_processes enable row level security;
create policy "own rows" on public.user_watched_processes for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Tokeny push: data odświeżenia + rejestracja przez RPC
-- ---------------------------------------------------------------------------

alter table public.push_tokens add column updated_at timestamptz not null default now();
create index push_tokens_token_idx on public.push_tokens (token);

-- Aplikacja wywołuje po zalogowaniu (także anonimowym) i przy każdym starcie:
--   supabase.rpc('register_push_token', { p_token: 'ExponentPushToken[…]', p_platform: 'android' | 'ios' })
-- Ten sam token u innego użytkownika (np. reinstalacja → nowe konto anonimowe) jest przenoszony,
-- żeby urządzenie nie dostawało pushy podwójnie. Wyrejestrowanie: zwykły delete z push_tokens (RLS „own rows”).
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'register_push_token: wymagane zalogowanie' using errcode = '28000';
  end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[^]]+\]$' then
    raise exception 'register_push_token: nieprawidłowy token Expo' using errcode = '22023';
  end if;
  if p_platform not in ('android', 'ios') then
    raise exception 'register_push_token: platforma musi być android lub ios' using errcode = '22023';
  end if;

  delete from public.push_tokens where token = p_token and user_id <> uid;
  insert into public.push_tokens (user_id, token, platform)
  values (uid, p_token, p_platform)
  on conflict (user_id, token) do update set platform = excluded.platform, updated_at = now();
end;
$$;

revoke execute on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Zdarzenia, log powiadomień, wysłane pushe, tickety Expo
-- ---------------------------------------------------------------------------

create table public.notification_events (
  id             bigint generated always as identity primary key,
  -- np. 'act_published:DU/2026/1245', 'process_step:10/2557:senate', 'act_entry:DU/2026/1245:2026-12-19'
  event_key      text not null unique,
  kind           text not null
                 check (kind in ('act_published', 'act_entry', 'process_new', 'process_step', 'process_closed')),
  act_eli        text,
  process_term   int,
  process_number text,
  payload        jsonb not null default '{}',   -- migawka: step, previous_step, closed_kind, date, staged, provisions
  created_at     timestamptz not null default now(),
  expires_at     timestamptz,                   -- po tym czasie zdarzenie nie jest już aktualne (act_entry: północ)
  processed_at   timestamptz,                   -- rozesłane do notification_log (albo porzucone)
  check ((act_eli is not null) <> (process_term is not null and process_number is not null))
);

create index notification_events_pending_idx on public.notification_events (created_at) where processed_at is null;

create table public.notification_pushes (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  title       text not null,
  body        text not null,
  data        jsonb not null,
  event_count int  not null,
  sent_at     timestamptz not null default now()
);

create index notification_pushes_user_idx on public.notification_pushes (user_id, sent_at desc);

create table public.notification_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  event_id   bigint not null references public.notification_events (id) on delete cascade,
  event_key  text not null,
  reason     text not null check (reason in ('watched', 'watched_amended', 'watched_consolidated', 'topic')),
  topic_slug text,
  status     text not null default 'pending'
             check (status in ('pending', 'sent', 'failed', 'expired', 'no_token')),
  push_id    bigint references public.notification_pushes (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, event_key)
);

create index notification_log_pending_idx on public.notification_log (created_at) where status = 'pending';
create index notification_log_user_idx on public.notification_log (user_id, created_at desc);
create index notification_log_push_idx on public.notification_log (push_id) where push_id is not null;

create table public.push_tickets (
  ticket_id  text primary key,                  -- id z odpowiedzi Expo (do getReceipts)
  push_id    bigint not null references public.notification_pushes (id) on delete cascade,
  token      text not null,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  status     text check (status in ('ok', 'error', 'missing')),
  error      text
);

create index push_tickets_unchecked_idx on public.push_tickets (created_at) where checked_at is null;
create index push_tickets_checked_idx on public.push_tickets (checked_at) where checked_at is not null;

alter table public.notification_events enable row level security;
alter table public.notification_pushes enable row level security;
alter table public.notification_log    enable row level security;
alter table public.push_tickets        enable row level security;

-- Historia powiadomień w aplikacji: użytkownik czyta tylko swoje wpisy; zapis wyłącznie backend.
create policy "own rows read" on public.notification_log for select to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Triggery: zdarzenia z zapisu aktów i procesów
-- ---------------------------------------------------------------------------

-- Nowy akt DU. Tylko świeże (stare akty trafiają do bazy np. przy zmianie statusu – to nie „nowość”).
-- AFTER INSERT nie odpala się dla upsertu, który skończył się aktualizacją – i o to chodzi.
create or replace function public.notify_on_act_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.publisher = 'DU' and new.announcement_date >= current_date - 7 then
    insert into public.notification_events (event_key, kind, act_eli)
    values ('act_published:' || new.eli, 'act_published', new.eli)
    on conflict (event_key) do nothing;
  end if;
  return null;
end;
$$;

create trigger acts_notify_insert
  after insert on public.acts
  for each row execute function public.notify_on_act_insert();

-- Projekt ustawy: nowy (BILL, świeży), dalszy krok paska albo zamknięcie bez publikacji.
-- Klucz zdarzenia zawiera krok – powrót do tego samego kroku nie wyśle drugiego powiadomienia.
create or replace function public.notify_on_process_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  k text := new.term || '/' || new.number;
begin
  if tg_op = 'INSERT' then
    if new.document_type_enum = 'BILL' and new.closed_kind is null
       and coalesce(new.process_start_date, current_date) >= current_date - 14 then
      insert into public.notification_events (event_key, kind, process_term, process_number, payload)
      values ('process_new:' || k, 'process_new', new.term, new.number,
              jsonb_build_object('step', new.current_step))
      on conflict (event_key) do nothing;
    end if;
    return null;
  end if;

  if new.closed_kind is not null and new.closed_kind is distinct from old.closed_kind then
    insert into public.notification_events (event_key, kind, process_term, process_number, payload)
    values ('process_closed:' || k, 'process_closed', new.term, new.number,
            jsonb_build_object('closed_kind', new.closed_kind, 'closed_outcome', new.closed_outcome,
                               'step', new.current_step))
    on conflict (event_key) do nothing;
  elsif new.current_step > old.current_step then
    -- tylko do przodu: cofnięcie kroku to korekta danych w API, nie wiadomość dla użytkownika
    insert into public.notification_events (event_key, kind, process_term, process_number, payload)
    values ('process_step:' || k || ':' || new.current_step, 'process_step', new.term, new.number,
            jsonb_build_object('step', new.current_step, 'previous_step', old.current_step))
    on conflict (event_key) do nothing;
  end if;
  return null;
end;
$$;

create trigger processes_notify_change
  after insert or update of current_step, closed_kind on public.processes
  for each row execute function public.notify_on_process_change();

-- ---------------------------------------------------------------------------
-- Zdarzenia „jutro wchodzi w życie” (wywołuje funkcja notify po południu; idempotentne)
-- ---------------------------------------------------------------------------

create or replace function public.notify_enqueue_entry_events(target date)
returns int
language sql
security invoker
set search_path = ''
as $$
  with ins as (
    insert into public.notification_events (event_key, kind, act_eli, payload, expires_at)
    select 'act_entry:' || a.eli || ':' || target::text,
           'act_entry',
           a.eli,
           jsonb_build_object(
             'date', target::text,
             'staged', a.entry_into_force is distinct from target,
             'provisions', (select string_agg(s->>'provisions', '; ')
                              from jsonb_array_elements(a.staged_entry_dates) s
                             where s->>'date' = target::text)
           ),
           -- „jutro” przestaje być prawdą o północy czasu polskiego
           target::timestamp at time zone 'Europe/Warsaw'
      from public.acts a
     where a.publisher = 'DU'
       and (a.entry_into_force = target
            or a.staged_entry_dates @> jsonb_build_array(jsonb_build_object('date', target::text)))
       -- opublikowany dzień–dwa wcześniej: push o publikacji już podał datę wejścia w życie
       and (a.announcement_date is null or a.announcement_date < target - 1)
    on conflict (event_key) do nothing
    returning 1
  )
  select count(*)::int from ins;
$$;

-- ---------------------------------------------------------------------------
-- Widoki dla funkcji notify (tylko backend – security_invoker + RLS bez polityk dla anon/authenticated)
-- ---------------------------------------------------------------------------

create view public.notification_events_pending with (security_invoker = true) as
select e.id, e.event_key, e.kind, e.act_eli, e.process_term, e.process_number, e.payload,
       e.created_at, e.expires_at,
       (a.eli is not null or p.number is not null) as source_exists,
       coalesce(a.title, p.title) as title,
       a.type as act_type,
       coalesce(a.topics, p.topics, '{}') as topics,
       coalesce(a.text_status, p.summary_status) as content_status,
       coalesce((select array_agg(distinct r.to_eli) from public.act_references r
                  where r.from_eli = e.act_eli and r.ref_type = 'Akty zmienione'), '{}') as amended_elis,
       coalesce((select array_agg(distinct r.to_eli) from public.act_references r
                  where r.from_eli = e.act_eli and r.ref_type = 'Tekst jednolity dla aktu'), '{}') as consolidated_elis
  from public.notification_events e
  left join public.acts a on a.eli = e.act_eli
  left join public.processes p on p.term = e.process_term and p.number = e.process_number
 where e.processed_at is null;

create view public.notification_deliveries_pending with (security_invoker = true) as
select l.id as log_id, l.user_id, l.reason, l.topic_slug, l.created_at,
       e.event_key, e.kind, e.act_eli, e.process_term, e.process_number, e.payload, e.expires_at,
       coalesce(a.title, p.title) as title,
       a.entry_into_force
  from public.notification_log l
  join public.notification_events e on e.id = l.event_id
  left join public.acts a on a.eli = e.act_eli
  left join public.processes p on p.term = e.process_term and p.number = e.process_number
 where l.status = 'pending';

revoke all on public.notification_events_pending from anon, authenticated;
revoke all on public.notification_deliveries_pending from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Zapis wysyłki (wiele pushy w jednym wywołaniu RPC)
-- ---------------------------------------------------------------------------

-- pushes: [{user_id, title, body, data, event_count, log_ids: [..]}] → id pushy w tej samej kolejności.
-- Wpisy logu oznaczamy jako wysłane PRZED wysyłką (wolimy zgubić push niż wysłać go dwa razy);
-- nieudaną wysyłkę cofa notify_release_pushes.
create or replace function public.notify_record_pushes(pushes jsonb)
returns bigint[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item   jsonb;
  new_id bigint;
  ids    bigint[] := '{}';
begin
  for item in
    select value from jsonb_array_elements(pushes) with ordinality as x(value, ord) order by ord
  loop
    insert into public.notification_pushes (user_id, title, body, data, event_count)
    values ((item->>'user_id')::uuid, item->>'title', item->>'body', item->'data', (item->>'event_count')::int)
    returning id into new_id;

    update public.notification_log
       set status = 'sent', push_id = new_id, updated_at = now()
     where id in (select (jsonb_array_elements_text(item->'log_ids'))::bigint)
       and status = 'pending';

    ids := ids || new_id;
  end loop;
  return ids;
end;
$$;

create or replace function public.notify_release_pushes(push_ids bigint[], new_status text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new_status not in ('pending', 'failed') then
    raise exception 'notify_release_pushes: nieprawidłowy status %', new_status;
  end if;
  update public.notification_log
     set status = new_status, push_id = null, updated_at = now()
   where push_id = any(push_ids);
  delete from public.notification_pushes where id = any(push_ids);
end;
$$;

revoke execute on function public.notify_enqueue_entry_events(date) from public, anon, authenticated;
revoke execute on function public.notify_record_pushes(jsonb) from public, anon, authenticated;
revoke execute on function public.notify_release_pushes(bigint[], text) from public, anon, authenticated;
grant execute on function public.notify_enqueue_entry_events(date) to service_role;
grant execute on function public.notify_record_pushes(jsonb) to service_role;
grant execute on function public.notify_release_pushes(bigint[], text) to service_role;
-- funkcje triggerów nie są do wywoływania przez API
revoke execute on function public.notify_on_act_insert() from public, anon, authenticated;
revoke execute on function public.notify_on_process_change() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Cron: funkcja notify co 15 minut (sekrety w Vault – jak daily-sync).
-- Częściej niż raz dziennie, bo akty dostają streszczenia w kolejce (process-queue) stopniowo,
-- a potwierdzenia Expo trzeba odebrać ok. 15 min po wysyłce. Cisza nocna i limity – w kodzie funkcji.
-- ---------------------------------------------------------------------------

select cron.schedule(
  'notify',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key')
    ),
    body := jsonb_build_object('trigger', 'cron', 'scheduled_at', now()),
    timeout_milliseconds := 150000
  ) as request_id;
  $$
);
