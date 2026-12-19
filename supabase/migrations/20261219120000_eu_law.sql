-- Prawo UE w katalogu „Prawo” (ADR 003, docs/decyzje/003-prawo-ue.md).
--
-- law_acts      – obowiązujące rozporządzenia i dyrektywy UE: eli 'EU/<CELEX>', publisher 'EU', tj_eli = najnowsza
--                 wersja skonsolidowana ('EU/02006R0561-20241231'). Kod: _shared/eu/catalog.ts, npm run eu:catalog.
-- eu_cases      – wyroki i postanowienia Trybunału Sprawiedliwości UE / Sądu UE interpretujące te akty (metadane,
--                 tekst orzeczenia – link do EUR-Lex). Kod: _shared/eu/cases.ts.
-- Źródło: Urząd Publikacji UE (CELLAR), ponowne wykorzystanie wg decyzji 2011/833/UE. Bez AI.

-- ---------------------------------------------------------------------------
-- Wyszukiwarka: potoczne nazwy (RODO, „pakiet mobilności”) i szukanie po numerze aktu (561/2006)
-- ---------------------------------------------------------------------------

alter table public.law_acts add column search_alias text;    -- tylko do wyszukiwania; null dla większości aktów
alter table public.law_acts add column search_text text
  generated always as (lower(title || ' ' || coalesce(search_alias, ''))) stored;

drop index public.law_acts_title_trgm_idx;                   -- zastępuje go indeks na search_text
create index law_acts_search_trgm_idx on public.law_acts using gin (search_text extensions.gin_trgm_ops);
create index law_acts_publisher_idx on public.law_acts (publisher);

create table public.eu_cases (
  celex         text primary key,              -- '62009CJ0554'
  ecli          text,                          -- 'ECLI:EU:C:2011:523'
  case_number   text not null,                 -- 'C-554/09'
  judgment_date date,
  judgment_type text not null check (judgment_type in ('SENTENCE', 'DECISION')),
  court         text not null,                 -- 'Trybunał Sprawiedliwości UE' | 'Sąd Unii Europejskiej'
  heading       text not null,                 -- 'Wyrok Trybunału (pierwsza izba) z dnia 28 lipca 2011 r.'
  parties       text,
  request       text,                          -- kto pytał: 'Wniosek o wydanie orzeczenia w trybie prejudycjalnym: …'
  keywords      text,                          -- hasła urzędowe z tytułu orzeczenia
  act_elis      text[] not null,               -- akty z katalogu, których dotyczy: {'EU/32006R0561'}
  source_url    text not null,                 -- EUR-Lex (PL)
  fetched_at    timestamptz not null default now()
);

create index eu_cases_acts_idx on public.eu_cases using gin (act_elis);

alter table public.eu_cases enable row level security;
create policy "public read" on public.eu_cases for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------------
-- search_law – jak w 20261219100000_law_catalog.sql, a ponadto:
-- * szukanie w search_text (tytuł + potoczne nazwy),
-- * słowa z cyframi nie są skracane („561/2006” nie może znaleźć „561/2013”),
-- * numer w adresie aktu („561/2006” → „(WE) nr 561/2006”) jest pierwszy; akt trafiony numerem albo potoczną nazwą
--   pokazuje się także wtedy, gdy jest zmieniający („pakiet mobilności” to w większości akty zmieniające),
-- * kolejność typów: ustawy, akty UE Parlamentu i Rady, rozporządzenia krajowe i inne podstawowe akty UE, reszta,
-- * akty UE nie mają promulgation_date – sortujemy po dacie aktu.
-- ---------------------------------------------------------------------------

create or replace function public.search_law(
  p_query  text   default null,
  p_types  text[] default null,
  p_kinds  text[] default '{base}',
  p_topic  text   default null,
  p_limit  int    default 30,
  p_offset int    default 0
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  phrase text;
  phrase_like text;
  words text[];
  patterns text[];
  act_number text;
  lim int := least(greatest(coalesce(p_limit, 30), 1), 100);
  off int := least(greatest(coalesce(p_offset, 0), 0), 10000);
  result jsonb;
begin
  phrase := nullif(btrim(regexp_replace(lower(left(coalesce(p_query, ''), 200)), '\s+', ' ', 'g')), '');
  if phrase is not null then
    select array_agg(stem order by length(stem) desc, stem)
      into words
      from (select distinct
                   case when w ~ '[0-9]' then w
                        when length(w) >= 7 then left(w, length(w) - 2)
                        when length(w) >= 5 then left(w, length(w) - 1)
                        else w end as stem
              from (select regexp_replace(t, '^[^[:alnum:]§]+|[^[:alnum:]§]+$', '', 'g') as w
                      from regexp_split_to_table(phrase, ' ') as t) raw
             where length(w) >= 2) s;
    if words is null then
      return '[]'::jsonb;
    end if;
    words := words[1:8];
    patterns := array(
      select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' from unnest(words) as w);
    phrase_like := replace(replace(replace(phrase, '\', '\\'), '%', '\%'), '_', '\_');
    -- numer aktu UE w zapytaniu; same cyfry i ukośnik, więc bezpieczny w wyrażeniu regularnym
    act_number := substring(phrase from '(?:^|[^0-9])([0-9]{1,4}/[0-9]{1,4})(?:[^0-9]|$)');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'eli', h.eli, 'title', h.title, 'subject', h.subject, 'type', h.type, 'status', h.status,
           'kind', h.kind, 'display_address', h.display_address, 'promulgation_date', h.promulgation_date,
           'entry_into_force', h.entry_into_force, 'tj_eli', h.tj_eli, 'code_slug', h.code_slug,
           'has_text', exists (select 1 from public.law_texts t where t.eli = h.eli and t.status = 'done'))
           order by h.ord), '[]'::jsonb)
    into result
    from (
      select a.*,
             row_number() over (order by
               case when phrase is null then 0
                    when a.number_hit then -1
                    when lower(a.subject) like phrase_like || '%'
                      or lower(a.subject) like 'o ' || phrase_like || '%'
                      or lower(a.subject) like 'w sprawie ' || phrase_like || '%'
                      or a.alias_hit then 0
                    when lower(a.subject) like '%' || phrase_like || '%' then 1
                    else 2 end,
               case when phrase is null and a.eli = 'DU/1997/483' then 0 else 1 end,
               case when phrase is null and a.code_slug is not null then 0 else 1 end,
               case when a.type = 'Ustawa' then 0
                    when a.type in ('Rozporządzenie UE', 'Dyrektywa UE')
                      then case when a.title ilike '%Parlamentu Europejskiego i Rady%' and a.tj_eli is not null then 1 else 3 end
                    when a.type = 'Rozporządzenie' then 2
                    else 4 end,
               coalesce(a.promulgation_date, a.announcement_date) desc nulls last,
               a.eli desc) as ord
        from (select l.*,
                     (act_number is not null and l.publisher = 'EU'
                      and coalesce(l.display_address, '') ~ ('(^|[^0-9])' || act_number || '([^0-9]|$)')) as number_hit,
                     coalesce(length(phrase) >= 3 and lower(l.search_alias) like '%' || phrase_like || '%', false) as alias_hit
                from public.law_acts l
               where patterns is null or (l.search_text like patterns[1] and l.search_text like all (patterns))) a
       where (p_types is null or cardinality(p_types) = 0 or a.type = any (p_types))
         and (p_kinds is null or cardinality(p_kinds) = 0 or a.kind = any (p_kinds)
              or a.number_hit or a.alias_hit)
         and (p_topic is null or a.topics @> array[p_topic])
       order by ord
       limit lim offset off
    ) h;
  return result;
end;
$$;

-- search_text to kolumna techniczna; eu_case_count – ile orzeczeń TSUE dotyczy aktu.
create or replace function public.law_act(p_eli text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select (to_jsonb(a) - 'search_text' - 'search_alias') || jsonb_build_object(
           'text', (
             select jsonb_build_object('status', t.status, 'source_eli', t.source_eli, 'source_kind', t.source_kind,
                                       'format', t.format, 'source_url', t.source_url, 'fetched_at', t.fetched_at)
               from public.law_texts t
              where t.eli = a.eli),
           'eu_case_count', case when a.publisher = 'EU'
             then (select count(*)::int from public.eu_cases c where c.act_elis @> array[a.eli]) else 0 end)
    from public.law_acts a
   where a.eli = p_eli;
$$;

-- ---------------------------------------------------------------------------
-- Orzeczenia TSUE do aktu: {total, items: […]} od najnowszych. p_query – każde słowo musi wystąpić w nagłówku,
-- stronach, hasłach albo numerze sprawy (skracanie końcówek jak w search_law).
-- ---------------------------------------------------------------------------

create or replace function public.eu_case_law(
  p_eli    text,
  p_query  text default null,
  p_limit  int  default 20,
  p_offset int  default 0
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with pats as (
    select coalesce(array_agg('%' || replace(replace(replace(
             case when w ~ '[0-9]' then w when length(w) >= 7 then left(w, length(w) - 2)
                  when length(w) >= 5 then left(w, length(w) - 1) else w end,
             '\', '\\'), '%', '\%'), '_', '\_') || '%'), '{}') as list
      from (select regexp_replace(t, '^[^[:alnum:]§]+|[^[:alnum:]§]+$', '', 'g') as w
              from regexp_split_to_table(lower(left(coalesce(p_query, ''), 200)), '\s+') as t) x
     where length(w) >= 2
  ), hits as (
    select c.*
      from public.eu_cases c, pats
     where c.act_elis @> array[p_eli]
       and (cardinality(pats.list) = 0
            or lower(concat_ws(' ', c.case_number, c.heading, c.parties, c.request, c.keywords)) like all (pats.list))
  )
  select jsonb_build_object(
    'total', (select count(*)::int from hits),
    'items', coalesce((
      select jsonb_agg(to_jsonb(p) - 'act_elis' order by p.judgment_date desc nulls last, p.celex desc)
        from (select * from hits
               order by judgment_date desc nulls last, celex desc
               limit least(greatest(coalesce(p_limit, 20), 1), 100)
              offset greatest(coalesce(p_offset, 0), 0)) p), '[]'::jsonb));
$$;

revoke execute on function public.eu_case_law(text, text, int, int) from public;
grant execute on function public.eu_case_law(text, text, int, int) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Powiadomienia o prawie UE. Zdarzenia zapisuje skrypt eu:catalog (porównuje katalog przed zapisem i po):
--   eu_published    – nowy akt UE (do tematów użytkownika),
--   eu_consolidated – nowa wersja skonsolidowana obserwowanego aktu,
--   eu_case         – nowe orzeczenie TSUE do obserwowanego aktu (payload: case_number, heading, keywords, date).
-- ---------------------------------------------------------------------------

alter table public.notification_events drop constraint notification_events_kind_check;
alter table public.notification_events add constraint notification_events_kind_check
  check (kind in ('act_published', 'act_entry', 'process_new', 'process_step', 'process_closed',
                  'eu_published', 'eu_consolidated', 'eu_case'));

-- Widoki jak w 20261218110000_notifications.sql; tytuł i tematy aktów UE z law_acts.
create or replace view public.notification_events_pending with (security_invoker = true) as
select e.id, e.event_key, e.kind, e.act_eli, e.process_term, e.process_number, e.payload,
       e.created_at, e.expires_at,
       (a.eli is not null or p.number is not null or l.eli is not null) as source_exists,
       coalesce(a.title, p.title, l.title) as title,
       coalesce(a.type, l.type) as act_type,
       -- wersja skonsolidowana i orzeczenie to wiadomości dla obserwujących akt, nie dla całego tematu
       case when e.kind in ('eu_consolidated', 'eu_case') then '{}'::text[]
            else coalesce(a.topics, p.topics, l.topics, '{}') end as topics,
       coalesce((select array_agg(distinct r.to_eli) from public.act_references r
                  where r.from_eli = e.act_eli and r.ref_type = 'Akty zmienione'), '{}') as amended_elis,
       coalesce((select array_agg(distinct r.to_eli) from public.act_references r
                  where r.from_eli = e.act_eli and r.ref_type = 'Tekst jednolity dla aktu'), '{}') as consolidated_elis
  from public.notification_events e
  left join public.acts a on a.eli = e.act_eli
  left join public.processes p on p.term = e.process_term and p.number = e.process_number
  left join public.law_acts l on l.eli = e.act_eli and l.publisher = 'EU'
 where e.processed_at is null;

create or replace view public.notification_deliveries_pending with (security_invoker = true) as
select l.id as log_id, l.user_id, l.reason, l.topic_slug, l.created_at,
       e.event_key, e.kind, e.act_eli, e.process_term, e.process_number, e.payload, e.expires_at,
       coalesce(a.title, p.title, la.title) as title,
       coalesce(a.entry_into_force, la.entry_into_force) as entry_into_force
  from public.notification_log l
  join public.notification_events e on e.id = l.event_id
  left join public.acts a on a.eli = e.act_eli
  left join public.processes p on p.term = e.process_term and p.number = e.process_number
  left join public.law_acts la on la.eli = e.act_eli and la.publisher = 'EU'
 where l.status = 'pending';

revoke all on public.notification_events_pending from anon, authenticated;
revoke all on public.notification_deliveries_pending from anon, authenticated;
