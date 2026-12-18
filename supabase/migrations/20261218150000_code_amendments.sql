-- Zmiany kodeksów po tekście jednolitym („Ten artykuł zmieniono aktem DU/2026/xxx, obowiązuje od …”).
--
-- Źródło listy: API ELI, references['Nowelizacje po tekście jednolitym'] bieżącego tekstu jednolitego kodeksu
-- (ISAP: akty, których zmiany nie są jeszcze w tekście jednolitym). Zmieniane artykuły rozpoznaje skrypt
-- `npm run codes:amendments` z tekstu aktu zmieniającego (PDF → tekst → _shared/codes/amendments.ts), bez AI.
-- Wiersz wiąże się z tekstem jednolitym (tj_eli): po nowym tekście jednolitym stare wiersze przestają się liczyć.

create table public.code_amendments (
  code_eli          text not null,                 -- akt bazowy kodeksu, np. 'DU/1974/141'
  tj_eli            text not null,                 -- tekst jednolity, którego dotyczy lista nowelizacji
  act_eli           text not null,                 -- akt zmieniający, np. 'DU/2026/1466'
  act_title         text not null,
  act_date          date,                          -- data aktu (z listy ISAP)
  announcement_date date,
  entry_into_force  date,                          -- wejście w życie aktu (część przepisów może wejść później)
  articles          jsonb not null default '[]',   -- [{article: '22^1', op: 'change'|'add'|'repeal', resolved: bool}]
  status            text not null check (status in ('parsed', 'not_found', 'no_text')),
                                                   -- not_found: w tekście nie znaleziono artykułu zmieniającego kodeks
  parser_version    text not null,
  source_url        text not null,                 -- strona aktu w API ELI
  fetched_at        timestamptz not null default now(),
  primary key (code_eli, act_eli)
);

create index code_amendments_tj_idx on public.code_amendments (code_eli, tj_eli);

alter table public.code_amendments enable row level security;
create policy "public read" on public.code_amendments for select to anon, authenticated using (true);

-- Lista zmian bieżącego tekstu jednolitego kodeksu – od najwcześniej wchodzących w życie.
create or replace function public.code_amendments(p_code_eli text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'act_eli', a.act_eli, 'act_title', a.act_title, 'act_date', a.act_date,
           'announcement_date', a.announcement_date, 'entry_into_force', a.entry_into_force,
           'articles', a.articles, 'status', a.status, 'source_url', a.source_url, 'fetched_at', a.fetched_at)
         order by a.entry_into_force nulls last, a.act_eli), '[]'::jsonb)
    from public.code_amendments a
    join public.code_versions v on v.code_eli = a.code_eli and v.is_current and v.tj_eli = a.tj_eli
   where a.code_eli = p_code_eli;
$$;

revoke execute on function public.code_amendments(text) from public;
grant execute on function public.code_amendments(text) to anon, authenticated;
