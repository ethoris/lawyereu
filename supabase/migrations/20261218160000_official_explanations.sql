-- Oficjalne objaśnienia (kind = 'official'): linki do materiałów urzędowych, wczytywane skryptem
-- `npm run official:sync` z data/official/explanations.json. Jeden materiał (URL) na przepis.
-- details: {publisher, checked_at}.

create unique index explanations_official_unique_idx
  on public.explanations (code_eli, path, source_url) where kind = 'official';
