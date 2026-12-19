-- „Prawo”: katalog całego obowiązującego prawa z Dziennika Ustaw + teksty + cache orzecznictwa (ADR 002,
-- docs/decyzje/002-cale-prawo.md). Bez AI – wszystko deterministycznie z API ELI i SAOS.
--
-- law_acts      – npm run law:catalog (codziennie): /eli/acts/search?publisher=DU&type=…&inForce=1, filtr statusu,
--                 najnowszy tekst jednolity z obwieszczeń (references['Tekst jednolity dla aktu']).
--                 Kod: supabase/functions/_shared/law/catalog.ts.
-- law_texts     – Edge Function law-text (na żądanie; HTML albo PDF ≤ 600 KB) i npm run law:texts (offline, duże PDF-y).
--                 Tekst aktu prawnego nie jest przedmiotem prawa autorskiego (art. 4 pr. aut.) – w całości.
--                 Przechowujemy tylko clean_text (bez PDF w Storage i bez raw_text – oszczędność miejsca).
-- law_case_law_cache – Edge Function law-case-law (SAOS, 24 h); bez dostępu publicznego.

create table public.law_acts (
  eli                  text primary key,            -- 'DU/1997/602'
  publisher            text not null,               -- 'DU'
  year                 int  not null,
  position             int  not null,
  title                text not null,
  subject              text not null,               -- przedmiot: 'Prawo o ruchu drogowym', 'w sprawie …'
  type                 text not null,               -- 'Ustawa', 'Rozporządzenie', 'Umowa międzynarodowa', …
  status               text,                        -- status ISAP, np. 'obowiązujący', 'akt posiada tekst jednolity'
  in_force             text,                        -- 'IN_FORCE' | 'NOT_IN_FORCE' | 'UNKNOWN'
  kind                 text not null check (kind in ('base', 'amending', 'ratification')),
  announcement_date    date,                        -- data wydania aktu (announcementDate z API)
  promulgation_date    date,                        -- data ogłoszenia w Dzienniku Ustaw
  entry_into_force     date,
  display_address      text,                        -- 'Dz.U. 1997 nr 98 poz. 602'
  keywords             text[] not null default '{}',
  topics               text[] not null default '{}',-- z topics.isap_keywords (zapasowo topics.title_patterns)
  has_html             boolean not null default false,
  tj_eli               text,                        -- najnowszy tekst jednolity (obwieszczenie) albo null
  tj_display           text,
  tj_announcement_date date,
  tj_has_html          boolean,                     -- null, gdy brak TJ
  amendments_after_tj  jsonb not null default '[]', -- [{eli, date}] – „Nowelizacje po tekście jednolitym” obwieszczenia
  amending_count       int  not null default 0,     -- liczba „Akty zmieniające”
  tk_rulings           jsonb not null default '[]', -- [{eli}] – „Orzeczenie TK”
  executive_count      int  not null default 0,     -- liczba „Akty wykonawcze”
  code_slug            text,                        -- 'kp' itd., gdy akt jest kodeksem z tabeli codes
  saos_code            text,                        -- SAOS lawJournalEntryCode aktu bazowego: '1997/602'
  source_url           text not null,               -- https://api.sejm.gov.pl/eli/acts/DU/1997/602
  isap_url             text,
  change_date          timestamptz,                 -- changeDate z API
  fetched_at           timestamptz not null default now()
);

create index law_acts_title_trgm_idx on public.law_acts using gin (lower(title) extensions.gin_trgm_ops);
create index law_acts_type_kind_idx  on public.law_acts (type, kind, promulgation_date desc);
create index law_acts_topics_idx     on public.law_acts using gin (topics);
create index law_acts_code_slug_idx  on public.law_acts (code_slug) where code_slug is not null;

create table public.law_texts (
  eli             text primary key references public.law_acts (eli) on delete cascade,
  status          text not null check (status in ('done', 'deferred', 'failed')),
                                                    -- deferred: plik za duży na Edge Function – skrypt law:texts --deferred
  source_eli      text not null,                    -- tekst jednolity albo sam akt
  source_kind     text not null check (source_kind in ('tj', 'act')),
  format          text check (format in ('html', 'pdf')),
  file_name       text,                             -- 'text.html', 'D20241251.pdf', 'D19970483Lj.pdf'
  source_url      text,                             -- adres HTML/pliku w API ELI
  size_bytes      bigint,
  cleaner_version text,                             -- 'law-html@1', 'clean@1.1.0', 'clean@1.1.0+isap-stamps@1'
  clean_text      text,                             -- jeden akapit / jednostka na wiersz
  footnotes       jsonb not null default '[]',      -- [{label, page, pages, text}] (z HTML: page = null)
  error           text,
  requested_at    timestamptz,                      -- ostatnie żądanie z aplikacji (law-text)
  fetched_at      timestamptz not null default now()
);

create index law_texts_status_idx on public.law_texts (status) where status <> 'done';

create table public.law_case_law_cache (
  key        text primary key,                      -- 'v1|DU/1997/602|SUPREME|art. 10|0'
  payload    jsonb not null,                        -- odpowiedź law-case-law
  fetched_at timestamptz not null default now()
);

alter table public.law_acts           enable row level security;
alter table public.law_texts          enable row level security;
alter table public.law_case_law_cache enable row level security;

create policy "public read" on public.law_acts  for select to anon, authenticated using (true);
create policy "public read" on public.law_texts for select to anon, authenticated using (true);
-- law_case_law_cache: brak polityk = brak dostępu poza backendem (Edge Function z kluczem secret)

-- ---------------------------------------------------------------------------
-- Wyszukiwarka całego prawa.
-- Zapytanie: każde słowo (bez wielkości liter, ≥ 2 znaki) musi wystąpić w tytule; słowa skracamy o końcówkę
-- jak w search_code (≥ 7 znaków – o 2, 5–6 – o 1), więc „ruch drogowy” znajduje też „ruchu drogowym”.
-- Kolejność z zapytaniem: przedmiot zaczyna się od zapytania (także po „o ” / „w sprawie ”: „podatku dochodowym”
-- → „o podatku dochodowym od osób fizycznych”) → przedmiot zawiera zapytanie → reszta; w grupie
-- ustawy przed rozporządzeniami przed resztą, potem nowsze (data ogłoszenia). Bez zapytania: Konstytucja,
-- kodeksy, potem ustawy, rozporządzenia, reszta – wg daty ogłoszenia malejąco.
-- Wynik: [{eli, title, subject, type, status, kind, display_address, promulgation_date, entry_into_force, tj_eli,
-- code_slug, has_text}]. Tabele są publiczne – bez security definer.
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
  lim int := least(greatest(coalesce(p_limit, 30), 1), 100);
  off int := least(greatest(coalesce(p_offset, 0), 0), 10000);
  result jsonb;
begin
  phrase := nullif(btrim(regexp_replace(lower(left(coalesce(p_query, ''), 200)), '\s+', ' ', 'g')), '');
  if phrase is not null then
    select array_agg(stem order by length(stem) desc, stem)
      into words
      from (select distinct
                   case when length(w) >= 7 then left(w, length(w) - 2)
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
                    when lower(a.subject) like phrase_like || '%'
                      or lower(a.subject) like 'o ' || phrase_like || '%'
                      or lower(a.subject) like 'w sprawie ' || phrase_like || '%' then 0
                    when lower(a.subject) like '%' || phrase_like || '%' then 1
                    else 2 end,
               case when phrase is null and a.eli = 'DU/1997/483' then 0 else 1 end,
               case when phrase is null and a.code_slug is not null then 0 else 1 end,
               case a.type when 'Ustawa' then 0 when 'Rozporządzenie' then 1 else 2 end,
               a.promulgation_date desc nulls last,
               a.eli desc) as ord
        from public.law_acts a
       where (p_types is null or cardinality(p_types) = 0 or a.type = any (p_types))
         and (p_kinds is null or cardinality(p_kinds) = 0 or a.kind = any (p_kinds))
         and (p_topic is null or a.topics @> array[p_topic])
         and (patterns is null or (lower(a.title) like patterns[1] and lower(a.title) like all (patterns)))
       order by ord
       limit lim offset off
    ) h;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Akt: wszystkie pola law_acts + stan tekstu ({status, source_eli, source_kind, format, source_url, fetched_at}
-- albo null). null = brak aktu w katalogu.
-- ---------------------------------------------------------------------------

create or replace function public.law_act(p_eli text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select to_jsonb(a) || jsonb_build_object('text', (
           select jsonb_build_object('status', t.status, 'source_eli', t.source_eli, 'source_kind', t.source_kind,
                                     'format', t.format, 'source_url', t.source_url, 'fetched_at', t.fetched_at)
             from public.law_texts t
            where t.eli = a.eli))
    from public.law_acts a
   where a.eli = p_eli;
$$;

-- ---------------------------------------------------------------------------
-- Tekst aktu: {eli, source_eli, source_kind, format, source_url, fetched_at, clean_text, footnotes} albo null
-- (tekstu nie ma w bazie – wtedy aplikacja woła Edge Function law-text).
-- ---------------------------------------------------------------------------

create or replace function public.law_text(p_eli text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'eli', t.eli, 'source_eli', t.source_eli, 'source_kind', t.source_kind, 'format', t.format,
           'source_url', t.source_url, 'fetched_at', t.fetched_at, 'clean_text', t.clean_text,
           'footnotes', t.footnotes)
    from public.law_texts t
   where t.eli = p_eli and t.status = 'done' and t.clean_text is not null;
$$;

revoke execute on function public.search_law(text, text[], text[], text, int, int) from public;
revoke execute on function public.law_act(text) from public;
revoke execute on function public.law_text(text) from public;
grant execute on function public.search_law(text, text[], text[], text, int, int) to anon, authenticated;
grant execute on function public.law_act(text) to anon, authenticated;
grant execute on function public.law_text(text) to anon, authenticated;
