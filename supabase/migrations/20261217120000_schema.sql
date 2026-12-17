-- Radar Przepisów – schemat bazy (Etap 1)
-- Zob. docs/PLAN.md („Model danych”) i docs/decyzje/001-teksty-aktow-z-pdf.md

create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------------------
-- Tematy
-- ---------------------------------------------------------------------------

create table public.topics (
  slug        text primary key,
  name        text not null,
  description text,
  -- słowa kluczowe ISAP (keywords z API ELI), które przypisują akt do tematu bez AI
  isap_keywords text[] not null default '{}',
  sort_order  int not null default 0
);

-- ---------------------------------------------------------------------------
-- Akty (Dziennik Ustaw / Monitor Polski) – API ELI
-- ---------------------------------------------------------------------------

create table public.acts (
  eli               text primary key,            -- np. 'DU/2026/1245'
  publisher         text not null,               -- 'DU' | 'MP'
  year              int  not null,
  position          int  not null,
  title             text not null,
  type              text,                        -- 'Ustawa', 'Rozporządzenie', 'Obwieszczenie', …
  status            text,                        -- status z ISAP, np. 'obowiązujący'
  announcement_date date,
  promulgation_date date,
  entry_into_force  date,                        -- brak dla obwieszczeń
  -- etapowe wejście w życie z pola comments: [{date, provisions}] (np. „art. 1 pkt 3 … z dniem 1 stycznia 2027 r.”)
  staged_entry_dates jsonb not null default '[]',
  entry_into_force_notes text,                   -- pełny tekst comments
  valid_from        date,
  display_address   text,                        -- np. 'Dz.U. 2024 poz. 1562'
  in_force          text,                        -- 'IN_FORCE' | 'NOT_IN_FORCE' | 'UNKNOWN' | null
  repeal_date       date,
  keywords          text[] not null default '{}',
  has_html          boolean not null default false,
  has_pdf           boolean not null default false,
  topics            text[] not null default '{}',
  topics_source     text check (topics_source in ('keywords', 'ai', 'manual')),
  summary_ai        text,
  summary_details   jsonb,                       -- {key_changes[], affected[], input_truncated, usage}
  summary_model     text,
  summary_prompt_version text,
  summary_generated_at timestamptz,
  -- kolejka przetwarzania treści (PDF → tekst → streszczenie), po jednym akcie na wywołanie funkcji
  -- (limit 2 s CPU w Edge Functions). 'deferred' = za duży na Edge Function, do skryptu offline.
  text_status       text not null default 'pending'
                    check (text_status in ('pending', 'processing', 'done', 'failed', 'deferred', 'skipped')),
  text_attempts     int  not null default 0,
  text_error        text,
  text_claimed_at   timestamptz,
  source_url        text not null,               -- https://api.sejm.gov.pl/eli/acts/DU/2026/1245
  isap_url          text,
  change_date       timestamptz,                 -- changeDate z API (do synchronizacji)
  raw               jsonb not null,              -- pełna odpowiedź API – pozwala przeliczyć pola bez sieci
  fetched_at        timestamptz not null default now(),
  unique (publisher, year, position)
);

create index acts_announcement_date_idx on public.acts (announcement_date desc);
create index acts_entry_into_force_idx  on public.acts (entry_into_force);
create index acts_topics_idx            on public.acts using gin (topics);
create index acts_title_trgm_idx        on public.acts using gin (title extensions.gin_trgm_ops);
create index acts_text_queue_idx        on public.acts (announcement_date desc) where text_status in ('pending', 'failed', 'processing');

create table public.act_references (
  id        bigint generated always as identity primary key,
  from_eli  text not null references public.acts (eli) on delete cascade,
  to_eli    text not null,                       -- bez FK: akt docelowy może nie być jeszcze pobrany
  ref_type  text not null,                       -- klucz z references, np. 'Akty zmienione'
  art       text,                                -- np. 'art. 5' (gdy API podaje)
  ref_date  date,
  unique nulls not distinct (from_eli, to_eli, ref_type, art)
);

create index act_references_to_idx on public.act_references (to_eli, ref_type);

-- ---------------------------------------------------------------------------
-- Procesy legislacyjne (projekty ustaw) – API Sejmu
-- ---------------------------------------------------------------------------

-- Kroki paska postępu w aplikacji
create type public.legislative_step as enum (
  'submitted',       -- wpłynięcie
  'first_reading',   -- I czytanie
  'second_reading',  -- II czytanie
  'third_reading',   -- III czytanie
  'senate',          -- Senat
  'president',       -- Prezydent
  'published'        -- publikacja w Dz.U.
);

create table public.processes (
  term               int  not null,
  number             text not null,              -- numer druku (np. '2557')
  title              text not null,
  title_final        text,
  document_type      text,
  document_type_enum text,
  passed             boolean not null default false,
  current_step       public.legislative_step not null default 'submitted',
  -- zakończony bez publikacji (odrzucony, wycofany, weto nieodrzucone…) – opis z ostatniego etapu
  closed_outcome     text,
  closed_kind        text check (closed_kind in ('rejected', 'withdrawn', 'veto_upheld', 'other')),
  eli                text,                       -- akt w Dz.U. po publikacji (bez FK – może nie być pobrany)
  urgency_status     text,
  process_start_date date,
  closure_date       date,                       -- koniec prac w Sejmie (NIE data publikacji)
  change_date        timestamptz,
  topics             text[] not null default '{}',
  topics_source      text check (topics_source in ('keywords', 'ai', 'manual')),
  summary_ai         text,
  summary_details    jsonb,
  summary_model      text,
  summary_prompt_version text,
  summary_generated_at timestamptz,
  summary_status     text not null default 'pending'
                     check (summary_status in ('pending', 'processing', 'done', 'failed', 'skipped')),
  summary_attempts   int  not null default 0,
  summary_error      text,
  summary_claimed_at timestamptz,
  source_url         text not null,
  raw                jsonb not null,
  fetched_at         timestamptz not null default now(),
  primary key (term, number)
);

create index processes_change_date_idx on public.processes (change_date desc);
create index processes_eli_idx         on public.processes (eli) where eli is not null;
create index processes_topics_idx      on public.processes using gin (topics);

create table public.process_stages (
  id            bigint generated always as identity primary key,
  term          int  not null,
  number        text not null,
  ordinal       int  not null,                   -- kolejność w spłaszczonym drzewie
  parent_ordinal int,
  stage_name    text not null,
  stage_type    text not null,
  stage_date    date,
  sitting_num   int,
  decision      text,
  step          public.legislative_step,         -- krok paska, jeśli etap na niego wpływa
  raw           jsonb not null,
  foreign key (term, number) references public.processes (term, number) on delete cascade,
  unique (term, number, ordinal)
);

-- ---------------------------------------------------------------------------
-- Pliki źródłowe i teksty (warstwy 1–2, decyzja 001)
-- ---------------------------------------------------------------------------

create table public.source_files (
  id           bigint generated always as identity primary key,
  eli          text not null,
  text_type    text not null check (text_type in ('O', 'T', 'U', 'H', 'I')),
  file_name    text not null,
  storage_path text not null,                    -- ścieżka w buckecie act-files
  sha256       text not null unique,
  size_bytes   bigint not null,
  content_type text not null,
  source_url   text not null,
  fetched_at   timestamptz not null default now()
);

create index source_files_eli_idx on public.source_files (eli, text_type);

create table public.source_texts (
  id              bigint generated always as identity primary key,
  source_file_id  bigint not null references public.source_files (id) on delete cascade,
  extractor       text not null,                 -- np. 'unpdf@3.1.0'
  cleaner_version text not null,
  raw_text        text not null,
  clean_text      text not null,
  page_offsets    jsonb,                         -- [{page, start, end}] w clean_text
  footnotes       jsonb not null default '[]',   -- przypisy wycięte z clean_text: [{label, page, pages, text}]
  warnings        jsonb not null default '[]',   -- ostrzeżenia czyszczenia (do przeglądu)
  extracted_at    timestamptz not null default now(),
  unique (source_file_id, extractor, cleaner_version)
);

-- ---------------------------------------------------------------------------
-- Kodeksy (warstwa 3) i objaśnienia
-- ---------------------------------------------------------------------------

create table public.code_versions (
  id             bigint generated always as identity primary key,
  code_eli       text not null,                  -- akt bazowy, np. 'DU/1974/141'
  tj_eli         text not null,                  -- tekst jednolity, np. 'DU/2026/1245'
  source_text_id bigint not null references public.source_texts (id),
  parser_version text not null,
  valid_from     date,
  is_current     boolean not null default false,
  stats          jsonb,                          -- raport parsowania: liczby jednostek, ostrzeżenia
  parsed_at      timestamptz not null default now(),
  unique (source_text_id, parser_version)
);

create unique index code_versions_one_current_idx
  on public.code_versions (code_eli) where is_current;

create table public.code_units (
  id              bigint generated always as identity primary key,
  code_version_id bigint not null references public.code_versions (id) on delete cascade,
  parent_id       bigint references public.code_units (id) on delete cascade,
  unit_type       text not null check (unit_type in
                    ('czesc', 'ksiega', 'tytul', 'dzial', 'rozdzial', 'oddzial', 'art', 'par', 'ust', 'pkt', 'lit', 'tiret')),
  label           text not null,                 -- np. 'Art. 22¹', '§ 1²'
  path            text not null,                 -- stabilny klucz, np. 'art=22^1/par=1'
  ordinal         int  not null,
  text            text not null,
  is_repealed     boolean not null default false,
  content_hash    text not null,
  page_from       int,
  page_to         int,
  unique (code_version_id, path)
);

create index code_units_parent_idx on public.code_units (parent_id);
create index code_units_text_trgm_idx on public.code_units using gin (text extensions.gin_trgm_ops);

create table public.explanations (
  id            bigint generated always as identity primary key,
  code_eli      text not null,
  path          text not null,
  content_hash  text not null,                   -- interpretacja dotyczy konkretnej treści przepisu
  kind          text not null check (kind in ('official', 'case_law', 'ai')),
  title         text,
  content       text,                            -- dla 'official': własne jednozdaniowe streszczenie
  source_url    text,
  model         text,                            -- dla 'ai'
  generated_at  timestamptz not null default now()
);

create index explanations_lookup_idx on public.explanations (code_eli, path, content_hash, kind);

-- ---------------------------------------------------------------------------
-- Użytkownicy: tematy, obserwowane akty, tokeny push
-- ---------------------------------------------------------------------------

create table public.user_topics (
  user_id    uuid not null references auth.users (id) on delete cascade,
  topic_slug text not null references public.topics (slug) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, topic_slug)
);

create table public.user_watched_acts (
  user_id    uuid not null references auth.users (id) on delete cascade,
  eli        text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, eli)
);

create table public.push_tokens (
  user_id    uuid not null references auth.users (id) on delete cascade,
  token      text not null,
  platform   text not null check (platform in ('android', 'ios')),
  created_at timestamptz not null default now(),
  primary key (user_id, token)
);

-- ---------------------------------------------------------------------------
-- Zadania synchronizacji: stan i log
-- ---------------------------------------------------------------------------

create table public.sync_state (
  job             text primary key,              -- 'eli-acts', 'sejm-processes'
  last_success_at timestamptz not null
);

create table public.sync_runs (
  id          bigint generated always as identity primary key,
  job         text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  since       timestamptz,
  stats       jsonb not null default '{}',
  errors      jsonb not null default '[]'
);

create index sync_runs_job_idx on public.sync_runs (job, started_at desc);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

-- Dane publiczne: odczyt dla każdego (anon i zalogowani), zapis tylko z backendu (service role omija RLS)
alter table public.topics         enable row level security;
alter table public.acts           enable row level security;
alter table public.act_references enable row level security;
alter table public.processes      enable row level security;
alter table public.process_stages enable row level security;
alter table public.code_versions  enable row level security;
alter table public.code_units     enable row level security;
alter table public.explanations   enable row level security;

create policy "public read" on public.topics         for select to anon, authenticated using (true);
create policy "public read" on public.acts           for select to anon, authenticated using (true);
create policy "public read" on public.act_references for select to anon, authenticated using (true);
create policy "public read" on public.processes      for select to anon, authenticated using (true);
create policy "public read" on public.process_stages for select to anon, authenticated using (true);
create policy "public read" on public.code_versions  for select to anon, authenticated using (true);
create policy "public read" on public.code_units     for select to anon, authenticated using (true);
create policy "public read" on public.explanations   for select to anon, authenticated using (true);

-- Dane wewnętrzne: brak polityk = brak dostępu poza backendem
alter table public.source_files enable row level security;
alter table public.source_texts enable row level security;
alter table public.sync_state   enable row level security;
alter table public.sync_runs    enable row level security;

-- Dane użytkownika: tylko własne wiersze (także użytkownicy anonimowi – są w auth.users)
alter table public.user_topics       enable row level security;
alter table public.user_watched_acts enable row level security;
alter table public.push_tokens       enable row level security;

create policy "own rows" on public.user_topics for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.user_watched_acts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.push_tokens for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Storage: bucket na pliki źródłowe (prywatny; config.jsonc tworzy go lokalnie, to – na produkcji)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('act-files', 'act-files', false, 52428800, array['application/pdf', 'text/html'])
on conflict (id) do nothing;
