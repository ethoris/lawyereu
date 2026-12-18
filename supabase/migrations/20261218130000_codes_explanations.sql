-- Etap 3: kodeksy (warstwa 3) i objaśnienia.
-- Zob. docs/decyzje/001-teksty-aktow-z-pdf.md, supabase/functions/_shared/codes/parse.ts, _shared/saos/.

-- ---------------------------------------------------------------------------
-- codes: katalog kodeksów (lista w aplikacji, skrypt codes:sync, SAOS)
-- ---------------------------------------------------------------------------

-- Ta sama lista co supabase/functions/_shared/codes/catalog.ts (źródło: data/sources.md, sekcja „Kodeksy”).
create table public.codes (
  code_eli       text primary key,               -- akt bazowy, np. 'DU/1974/141'
  slug           text not null unique,           -- np. 'kp'
  name           text not null,                  -- 'Kodeks pracy'
  short_name     text not null,                  -- 'KP'
  journal_entry  text not null,                  -- SAOS lawJournalEntryCode, np. '1974/141'
  sort_order     int  not null default 0
);

alter table public.codes enable row level security;
create policy "public read" on public.codes for select to anon, authenticated using (true);

insert into public.codes (code_eli, slug, name, short_name, journal_entry, sort_order) values
  ('DU/1974/141', 'kp',  'Kodeks pracy',                          'KP',  '1974/141', 10),
  ('DU/1964/93',  'kc',  'Kodeks cywilny',                        'KC',  '1964/93',  20),
  ('DU/1997/553', 'kk',  'Kodeks karny',                          'KK',  '1997/553', 30),
  ('DU/1971/114', 'kw',  'Kodeks wykroczeń',                      'KW',  '1971/114', 40),
  ('DU/1964/59',  'kro', 'Kodeks rodzinny i opiekuńczy',          'KRO', '1964/59',  50),
  ('DU/1964/296', 'kpc', 'Kodeks postępowania cywilnego',         'KPC', '1964/296', 60),
  ('DU/1997/555', 'kpk', 'Kodeks postępowania karnego',           'KPK', '1997/555', 70),
  ('DU/1960/168', 'kpa', 'Kodeks postępowania administracyjnego', 'KPA', '1960/168', 80);

-- ---------------------------------------------------------------------------
-- code_units: wariant przepisu wydrukowanego w dwóch brzmieniach
-- ---------------------------------------------------------------------------

-- Tekst jednolity drukuje niektóre przepisy dwa razy: brzmienie obowiązujące i przyszłe (np. KP art. 94³).
-- Drugie ma ścieżkę z sufiksem '@future' (np. 'art=94^3@future') i variant = 'future'.
alter table public.code_units
  add column variant text check (variant in ('future'));

-- spis treści w kolejności tekstu + mapowanie parent_ordinal → parent_id w save_code_version
create unique index code_units_version_ordinal_idx on public.code_units (code_version_id, ordinal);
-- całe poddrzewo artykułu: path = 'art=22' or path like 'art=22/%'
create index code_units_version_path_idx on public.code_units (code_version_id, path text_pattern_ops);

-- ---------------------------------------------------------------------------
-- Zapis wersji kodeksu – jedna transakcja: wersja + jednostki + przełączenie is_current
-- ---------------------------------------------------------------------------

-- v:     {code_eli, tj_eli, source_text_id, parser_version, valid_from, stats}
-- units: [{ordinal, parent_ordinal, unit_type, label, path, text, is_repealed, variant, content_hash,
--          page_from, page_to}]
-- Zwraca id wersji. Ta sama (source_text_id, parser_version) już jest → zwraca istniejące id i tylko
-- ustawia ją jako bieżącą (idempotentne ponowne uruchomienie skryptu).
create or replace function public.save_code_version(v jsonb, units jsonb)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  vid bigint;
begin
  select id into vid
    from public.code_versions
   where source_text_id = (v->>'source_text_id')::bigint
     and parser_version = v->>'parser_version';

  if vid is null then
    insert into public.code_versions (code_eli, tj_eli, source_text_id, parser_version, valid_from, stats)
    values (v->>'code_eli', v->>'tj_eli', (v->>'source_text_id')::bigint, v->>'parser_version',
            (v->>'valid_from')::date, v->'stats')
    returning id into vid;

    insert into public.code_units (
      code_version_id, unit_type, label, path, ordinal, text, is_repealed, variant, content_hash,
      page_from, page_to
    )
    select vid, u->>'unit_type', u->>'label', u->>'path', (u->>'ordinal')::int, u->>'text',
           coalesce((u->>'is_repealed')::boolean, false), u->>'variant', u->>'content_hash',
           (u->>'page_from')::int, (u->>'page_to')::int
      from jsonb_array_elements(units) as u;

    -- Mapa ordinal → parent_ordinal w tabeli tymczasowej z statystykami: złączenie bezpośrednio
    -- z jsonb_array_elements dawało pętlę zagnieżdżoną O(n²) (KPC, 6,4 tys. jednostek → timeout).
    create temp table if not exists code_unit_parents (o int primary key, po int not null) on commit drop;
    truncate pg_temp.code_unit_parents;
    insert into pg_temp.code_unit_parents (o, po)
    select (u->>'ordinal')::int, (u->>'parent_ordinal')::int
      from jsonb_array_elements(units) as u
     where u->>'parent_ordinal' is not null;
    analyze pg_temp.code_unit_parents;

    update public.code_units c
       set parent_id = p.id
      from pg_temp.code_unit_parents m
      join public.code_units p on p.code_version_id = vid and p.ordinal = m.po
     where c.code_version_id = vid
       and c.ordinal = m.o;
  end if;

  update public.code_versions
     set is_current = false
   where code_eli = v->>'code_eli' and is_current and id <> vid;
  update public.code_versions set is_current = true where id = vid;
  return vid;
end;
$$;

revoke execute on function public.save_code_version(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_code_version(jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- explanations: szczegóły i unikalność (orzeczenia bez duplikatów)
-- ---------------------------------------------------------------------------

alter table public.explanations
  add column details jsonb;                -- case_law: {court, case_number, judgment_date, …}

-- Jedno orzeczenie (URL) na przepis.
create unique index explanations_case_law_unique_idx
  on public.explanations (code_eli, path, source_url) where kind = 'case_law';
