-- Etap 3 (aplikacja): odczyt kodeksów przez aplikację – lista, spis treści, artykuł, wyszukiwarka.
-- Funkcje tylko do odczytu (stable). Dane są publiczne (code_units/code_versions/codes – RLS „public read”);
-- security definer tylko dlatego, że źródło (source_files: URL pliku i data pobrania) nie ma polityki odczytu.
--
-- Dlaczego RPC, a nie zwykłe zapytania PostgREST:
-- * spis treści KPC ma > 2 tys. pozycji, a PostgREST oddaje najwyżej max_rows (1000) wierszy – jsonb to jedna wartość;
-- * spis nie potrzebuje pełnego tekstu artykułów (do 10 tys. znaków każdy) – wystarczy początek;
-- * artykuł = poddrzewo + brzmienie przyszłe + nagłówki nad nim + sąsiednie artykuły w jednym zapytaniu.

-- ---------------------------------------------------------------------------
-- Lista kodeksów z bieżącą wersją i źródłem
-- ---------------------------------------------------------------------------

create or replace function public.list_codes()
returns table (
  code_eli      text,
  slug          text,
  name          text,
  short_name    text,
  sort_order    int,
  version_id    bigint,
  tj_eli        text,
  valid_from    date,
  parsed_at     timestamptz,
  source_url    text,
  fetched_at    timestamptz,
  article_count int
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.code_eli, c.slug, c.name, c.short_name, c.sort_order,
         v.id, v.tj_eli, v.valid_from, v.parsed_at, f.source_url, f.fetched_at,
         (select count(*)::int
            from public.code_units u
           where u.code_version_id = v.id and u.unit_type = 'art' and u.variant is null)
    from public.codes c
    left join public.code_versions v on v.code_eli = c.code_eli and v.is_current
    left join public.source_texts t on t.id = v.source_text_id
    left join public.source_files f on f.id = t.source_file_id
   order by c.sort_order, c.code_eli;
$$;

-- ---------------------------------------------------------------------------
-- Informacje o bieżącej wersji jednego kodeksu (wspólne dla spisu i artykułu)
-- ---------------------------------------------------------------------------

create or replace function public.code_version_info(p_code_eli text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'code_eli', c.code_eli, 'slug', c.slug, 'name', c.name, 'short_name', c.short_name,
           'version_id', v.id, 'tj_eli', v.tj_eli, 'valid_from', v.valid_from, 'parsed_at', v.parsed_at,
           'source_url', f.source_url, 'fetched_at', f.fetched_at)
    from public.codes c
    left join public.code_versions v on v.code_eli = c.code_eli and v.is_current
    left join public.source_texts t on t.id = v.source_text_id
    left join public.source_files f on f.id = t.source_file_id
   where c.code_eli = p_code_eli;
$$;

-- ---------------------------------------------------------------------------
-- Spis treści: nagłówki (części … oddziały) i artykuły bieżącej wersji, w kolejności tekstu.
-- Bez paragrafów/punktów i bez drugich (przyszłych) brzmień artykułów – te pokazuje ekran artykułu
-- (has_future). Artykuły z początkiem tekstu (110 znaków) zamiast pełnego tekstu.
-- Wynik: {code: {...code_version_info}, items: [{id, parent_id?, unit_type, label, path, text, is_repealed?,
-- has_future?}]} (klucze z wartością false/null pominięte) albo null, gdy nie ma takiego kodeksu.
-- ---------------------------------------------------------------------------

create or replace function public.code_toc(p_code_eli text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with info as (
    select public.code_version_info(p_code_eli) as code
  ),
  items as (
    select u.ordinal,
           -- false/null pomijamy (jsonb_strip_nulls) – spis KPC ma > 2 tys. pozycji
           jsonb_strip_nulls(jsonb_build_object(
             'id', u.id,
             'parent_id', u.parent_id,
             'unit_type', u.unit_type,
             'label', u.label,
             'path', u.path,
             'text', case when u.unit_type = 'art' then left(u.text, 110) else u.text end,
             'is_repealed', nullif(u.is_repealed, false),
             'has_future', nullif(exists (
               select 1 from public.code_units f
                where f.code_version_id = u.code_version_id and f.path = u.path || '@future'), false)
           )) as item
      from public.code_units u, info
     where u.code_version_id = (info.code->>'version_id')::bigint
       and u.unit_type in ('czesc', 'ksiega', 'tytul', 'dzial', 'rozdzial', 'oddzial', 'art')
       and u.variant is null
  )
  select case when info.code is null then null else
    jsonb_build_object(
      'code', info.code,
      'items', coalesce((select jsonb_agg(items.item order by items.ordinal) from items), '[]'::jsonb))
  end
  from info;
$$;

-- ---------------------------------------------------------------------------
-- Artykuł: jednostki poddrzewa (z pełnym tekstem) w obu brzmieniach, nagłówki nad artykułem,
-- poprzedni i następny artykuł (bez brzmień przyszłych).
-- p_article_path: ścieżka artykułu bez wariantu, np. 'art=22^1' (aplikacja obcina '/par=…' i '@future').
-- Wynik: {code, article: [...jednostki brzmienia obowiązującego], future: [...brzmienie przyszłe],
--         ancestors: [{unit_type, label, text, path}] od najwyższego, prev: {path,label}|null, next: …}
-- albo null, gdy nie ma kodeksu; article = [] gdy nie ma artykułu.
-- ---------------------------------------------------------------------------

create or replace function public.code_article(p_code_eli text, p_article_path text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  info jsonb;
  vid bigint;
  art public.code_units;
  unit_cols text;
  result jsonb;
begin
  info := public.code_version_info(p_code_eli);
  if info is null then
    return null;
  end if;
  vid := (info->>'version_id')::bigint;

  select * into art
    from public.code_units
   where code_version_id = vid and path = p_article_path and unit_type = 'art';

  if art.id is null then
    return jsonb_build_object('code', info, 'article', '[]'::jsonb, 'future', '[]'::jsonb,
                              'ancestors', '[]'::jsonb, 'prev', null, 'next', null);
  end if;

  with recursive up as (
    select p.id, p.parent_id, p.unit_type, p.label, p.text, p.path, 1 as depth
      from public.code_units p where p.id = art.parent_id
    union all
    select p.id, p.parent_id, p.unit_type, p.label, p.text, p.path, up.depth + 1
      from public.code_units p join up on p.id = up.parent_id
  )
  select jsonb_build_object(
    'code', info,
    'article', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', u.id, 'parent_id', u.parent_id, 'unit_type', u.unit_type, 'label', u.label, 'path', u.path,
               'ordinal', u.ordinal, 'text', u.text, 'is_repealed', u.is_repealed, 'variant', u.variant,
               'content_hash', u.content_hash) order by u.ordinal)
        from public.code_units u
       where u.code_version_id = vid
         and (u.path = p_article_path or u.path like p_article_path || '/%')), '[]'::jsonb),
    'future', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', u.id, 'parent_id', u.parent_id, 'unit_type', u.unit_type, 'label', u.label, 'path', u.path,
               'ordinal', u.ordinal, 'text', u.text, 'is_repealed', u.is_repealed, 'variant', u.variant,
               'content_hash', u.content_hash) order by u.ordinal)
        from public.code_units u
       where u.code_version_id = vid
         and (u.path = p_article_path || '@future' or u.path like p_article_path || '@future/%')), '[]'::jsonb),
    'ancestors', coalesce((
      select jsonb_agg(jsonb_build_object('unit_type', up.unit_type, 'label', up.label, 'text', up.text,
                                          'path', up.path) order by up.depth desc)
        from up), '[]'::jsonb),
    'prev', (
      select jsonb_build_object('path', u.path, 'label', u.label)
        from public.code_units u
       where u.code_version_id = vid and u.unit_type = 'art' and u.variant is null and u.ordinal < art.ordinal
       order by u.ordinal desc limit 1),
    'next', (
      select jsonb_build_object('path', u.path, 'label', u.label)
        from public.code_units u
       where u.code_version_id = vid and u.unit_type = 'art' and u.variant is null and u.ordinal > art.ordinal
       order by u.ordinal asc limit 1)
  ) into result;

  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Wyszukiwarka po tekście: artykuły i nagłówki bieżącej wersji zawierające wszystkie słowa zapytania
-- (ILIKE, bez rozróżniania wielkości liter; indeks trigramowy code_units_text_trgm_idx).
-- Paragrafy i punkty pomijamy – ich tekst jest częścią tekstu artykułu (wynik byłby powielony).
-- Odmiana: słowo skracamy o końcówkę (≥ 7 znaków – o 2, 5–6 znaków – o 1), więc „urlop wypoczynkowy”
-- znajduje też „urlopu wypoczynkowego”. Ta sama reguła: app/src/lib/codeText.ts (searchStems).
-- Słowa krótsze niż 2 znaki są pomijane; brak słów ≥ 3 znaki → pusty wynik (zbyt ogólne zapytanie).
-- ---------------------------------------------------------------------------

create or replace function public.search_code(p_code_eli text, p_query text, p_limit int default 50)
returns table (
  path        text,
  unit_type   text,
  label       text,
  is_repealed boolean,
  variant     text,
  ordinal     int,
  snippet     text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  vid bigint;
  words text[];
  patterns text[];
  longest text;
  lim int := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  select v.id into vid from public.code_versions v where v.code_eli = p_code_eli and v.is_current;
  if vid is null then
    return;
  end if;

  select array_agg(stem order by length(stem) desc, stem)
    into words
    from (select distinct
                 case when length(w) >= 7 then left(w, length(w) - 2)
                      when length(w) >= 5 then left(w, length(w) - 1)
                      else w end as stem
            from (select regexp_replace(lower(t), '^[^[:alnum:]§]+|[^[:alnum:]§]+$', '', 'g') as w
                    from regexp_split_to_table(left(coalesce(p_query, ''), 200), '\s+') as t) raw
           where length(w) >= 2) s;
  if words is null or length(words[1]) < 3 then
    return;
  end if;
  words := words[1:6];
  longest := words[1];
  patterns := array(
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' from unnest(words) as w);

  return query
    select u.path, u.unit_type, u.label, u.is_repealed, u.variant, u.ordinal,
           (case when s.pos > 61 then '…' else '' end)
             || regexp_replace(substr(u.text, greatest(s.pos - 60, 1), 200), '\s+', ' ', 'g')
             || (case when greatest(s.pos - 60, 1) + 200 <= length(u.text) then '…' else '' end) as snippet
      from public.code_units u
      cross join lateral (select greatest(strpos(lower(u.text), longest), 1) as pos) s
     where u.code_version_id = vid
       and u.unit_type in ('czesc', 'ksiega', 'tytul', 'dzial', 'rozdzial', 'oddzial', 'art')
       and u.text ilike patterns[1]
       and u.text ilike all (patterns)
     order by u.ordinal
     limit lim;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tekst aktu z Dziennika Ustaw (szczegóły „Weszło”): wyczyszczony tekst z PDF i przypisy.
-- Tekst aktu prawnego nie jest przedmiotem prawa autorskiego (art. 4 pr. aut.) – pokazujemy go w całości.
-- null = tekstu jeszcze nie ma (kolejka, za duży PDF albo obwieszczenie o tekście jednolitym) – wtedy link do PDF.
-- ---------------------------------------------------------------------------

create or replace function public.act_text(p_eli text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'eli', f.eli, 'text_type', f.text_type, 'file_name', f.file_name,
           'source_url', f.source_url, 'fetched_at', f.fetched_at,
           'clean_text', t.clean_text, 'footnotes', t.footnotes,
           'page_count', case when jsonb_typeof(t.page_offsets) = 'array'
                              then jsonb_array_length(t.page_offsets) end)
    from public.source_files f
    join public.source_texts t on t.source_file_id = f.id
   where f.eli = p_eli
   order by t.extracted_at desc, t.id desc
   limit 1;
$$;

revoke execute on function public.list_codes() from public;
revoke execute on function public.code_version_info(text) from public;
revoke execute on function public.code_toc(text) from public;
revoke execute on function public.code_article(text, text) from public;
revoke execute on function public.search_code(text, text, int) from public;
grant execute on function public.list_codes() to anon, authenticated;
grant execute on function public.code_version_info(text) to anon, authenticated;
grant execute on function public.code_toc(text) to anon, authenticated;
grant execute on function public.code_article(text, text) to anon, authenticated;
grant execute on function public.search_code(text, text, int) to anon, authenticated;
revoke execute on function public.act_text(text) from public;
grant execute on function public.act_text(text) to anon, authenticated;
