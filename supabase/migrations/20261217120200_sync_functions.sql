-- Atomowy zapis danych z synchronizacji (wywoływane z Edge Function przez RPC, rolą service_role).
--
-- Dlaczego funkcje, a nie zwykły upsert z klienta:
-- - etapy procesu mają ordinal zależny od pozycji w drzewie, a API potrafi wstawić etap w środek –
--   trzeba usunąć stare etapy i wstawić nowe w jednej transakcji;
-- - odwołania aktu (references) też mogą zniknąć – zastępujemy cały zestaw.
-- Kolumny AI (summary_*, topics*) NIE są tu nadpisywane – wypełnia je osobny krok.

create or replace function public.sync_process(p jsonb, stages jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.processes as t (
    term, number, title, title_final, document_type, document_type_enum, passed,
    current_step, closed_outcome, closed_kind, eli, urgency_status,
    process_start_date, closure_date, change_date, source_url, raw, fetched_at, summary_status
  ) values (
    (p->>'term')::int, p->>'number', p->>'title', p->>'title_final', p->>'document_type',
    p->>'document_type_enum', (p->>'passed')::boolean,
    coalesce((p->>'current_step')::public.legislative_step, 'submitted'),
    p->>'closed_outcome', p->>'closed_kind', p->>'eli', p->>'urgency_status',
    (p->>'process_start_date')::date, (p->>'closure_date')::date, (p->>'change_date')::timestamptz,
    p->>'source_url', p->'raw', coalesce((p->>'fetched_at')::timestamptz, now()),
    -- streszczamy tylko projekty ustaw; uchwały, wnioski, informacje rządowe – pomijamy
    case when p->>'document_type_enum' = 'BILL' then 'pending' else 'skipped' end
  )
  on conflict (term, number) do update set
    title = excluded.title,
    title_final = excluded.title_final,
    document_type = excluded.document_type,
    document_type_enum = excluded.document_type_enum,
    passed = excluded.passed,
    -- element listy (bez etapów) nie niesie current_step/closed_* – wtedy zostaw wartości z bazy
    current_step = case when p ? 'current_step' then excluded.current_step else t.current_step end,
    closed_outcome = case when p ? 'closed_outcome' then excluded.closed_outcome else t.closed_outcome end,
    closed_kind = case when p ? 'closed_kind' then excluded.closed_kind else t.closed_kind end,
    eli = excluded.eli,
    urgency_status = excluded.urgency_status,
    process_start_date = excluded.process_start_date,
    closure_date = excluded.closure_date,
    change_date = excluded.change_date,
    source_url = excluded.source_url,
    raw = excluded.raw,
    fetched_at = excluded.fetched_at;

  if stages is not null then
    delete from public.process_stages
     where term = (p->>'term')::int and number = p->>'number';

    insert into public.process_stages (
      term, number, ordinal, parent_ordinal, stage_name, stage_type, stage_date,
      sitting_num, decision, step, raw
    )
    select (s->>'term')::int, s->>'number', (s->>'ordinal')::int, (s->>'parent_ordinal')::int,
           s->>'stage_name', s->>'stage_type', (s->>'stage_date')::date,
           (s->>'sitting_num')::int, s->>'decision', (s->>'step')::public.legislative_step, s->'raw'
      from jsonb_array_elements(stages) as s;
  end if;
end;
$$;

create or replace function public.sync_act(a jsonb, refs jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.acts as t (
    eli, publisher, year, position, title, type, status, announcement_date, promulgation_date,
    entry_into_force, staged_entry_dates, entry_into_force_notes, valid_from, display_address,
    in_force, repeal_date, keywords, has_html, has_pdf, source_url, isap_url, change_date, raw, fetched_at,
    text_status
  ) values (
    a->>'eli', a->>'publisher', (a->>'year')::int, (a->>'position')::int, a->>'title', a->>'type',
    a->>'status', (a->>'announcement_date')::date, (a->>'promulgation_date')::date,
    (a->>'entry_into_force')::date, coalesce(a->'staged_entry_dates', '[]'::jsonb),
    a->>'entry_into_force_notes', (a->>'valid_from')::date, a->>'display_address',
    a->>'in_force', (a->>'repeal_date')::date,
    coalesce(array(select jsonb_array_elements_text(a->'keywords')), '{}'),
    coalesce((a->>'has_html')::boolean, false), coalesce((a->>'has_pdf')::boolean, false),
    a->>'source_url', a->>'isap_url', (a->>'change_date')::timestamptz, a->'raw',
    coalesce((a->>'fetched_at')::timestamptz, now()),
    -- treść i streszczenie tylko dla świeżych aktów; stare akty pojawiają się w zmianach np. po uchyleniu
    case when (a->>'announcement_date')::date >= current_date - 60 then 'pending' else 'skipped' end
  )
  on conflict (eli) do update set
    title = excluded.title,
    type = excluded.type,
    status = excluded.status,
    announcement_date = excluded.announcement_date,
    promulgation_date = excluded.promulgation_date,
    entry_into_force = excluded.entry_into_force,
    staged_entry_dates = excluded.staged_entry_dates,
    entry_into_force_notes = excluded.entry_into_force_notes,
    valid_from = excluded.valid_from,
    display_address = excluded.display_address,
    in_force = excluded.in_force,
    repeal_date = excluded.repeal_date,
    keywords = excluded.keywords,
    has_html = excluded.has_html,
    has_pdf = excluded.has_pdf,
    source_url = excluded.source_url,
    isap_url = excluded.isap_url,
    change_date = excluded.change_date,
    raw = excluded.raw,
    fetched_at = excluded.fetched_at;

  if refs is not null then
    delete from public.act_references where from_eli = a->>'eli';
    insert into public.act_references (from_eli, to_eli, ref_type, art, ref_date)
    select r->>'from_eli', r->>'to_eli', r->>'ref_type', r->>'art', (r->>'ref_date')::date
      from jsonb_array_elements(refs) as r;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Kolejki: pobranie jednej pozycji do przetworzenia (bezpieczne przy równoległych wywołaniach)
-- ---------------------------------------------------------------------------

-- Następny akt do przetworzenia treści: pending, nieudany (poniżej limitu prób) lub zawieszony
-- w 'processing' dłużej niż stale_after (funkcja padła w trakcie). Najnowsze akty najpierw.
create or replace function public.claim_next_act_text(
  max_attempts int default 3,
  stale_after interval default interval '15 minutes'
)
returns setof public.acts
language sql
security invoker
set search_path = ''
as $$
  update public.acts a
     set text_status = 'processing',
         text_attempts = a.text_attempts + 1,
         text_claimed_at = now()
   where a.eli = (
     select c.eli
       from public.acts c
      where (c.text_status = 'pending')
         or (c.text_status = 'failed' and c.text_attempts < max_attempts)
         or (c.text_status = 'processing' and c.text_claimed_at < now() - stale_after and c.text_attempts < max_attempts)
      order by c.announcement_date desc nulls last, c.eli
      limit 1
      for update skip locked
   )
  returning a.*;
$$;

create or replace function public.claim_next_process_summary(
  max_attempts int default 3,
  stale_after interval default interval '15 minutes'
)
returns setof public.processes
language sql
security invoker
set search_path = ''
as $$
  update public.processes p
     set summary_status = 'processing',
         summary_attempts = p.summary_attempts + 1,
         summary_claimed_at = now()
   where (p.term, p.number) = (
     select c.term, c.number
       from public.processes c
      where (c.summary_status = 'pending')
         or (c.summary_status = 'failed' and c.summary_attempts < max_attempts)
         or (c.summary_status = 'processing' and c.summary_claimed_at < now() - stale_after and c.summary_attempts < max_attempts)
      order by c.process_start_date desc nulls last, c.number
      limit 1
      for update skip locked
   )
  returning p.*;
$$;

-- Tylko backend (service_role) może wywoływać funkcje zapisu.
revoke execute on function public.sync_process(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.sync_act(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.sync_process(jsonb, jsonb) to service_role;
grant execute on function public.sync_act(jsonb, jsonb) to service_role;
revoke execute on function public.claim_next_act_text(int, interval) from public, anon, authenticated;
revoke execute on function public.claim_next_process_summary(int, interval) from public, anon, authenticated;
grant execute on function public.claim_next_act_text(int, interval) to service_role;
grant execute on function public.claim_next_process_summary(int, interval) to service_role;
