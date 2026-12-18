-- Etap 5: „Usuń moje dane” (RODO art. 17) – wywoływane z aplikacji (ekran „O aplikacji”):
--   supabase.rpc('delete_my_data')  → potem wylogowanie lokalne i nowa sesja anonimowa.
--
-- Usuwamy użytkownika z auth.users. Kaskady (on delete cascade) usuwają resztę:
--   public.user_topics, public.user_watched_acts, public.user_watched_processes, public.push_tokens,
--   public.notification_pushes (→ public.push_tickets kaskadą po push_id), public.notification_log,
--   a w schemacie auth: identities, sessions (→ refresh_tokens), mfa_*, one_time_tokens itd.
-- Sprawdzone lokalnie zapytaniem o pg_constraint (confrelid = 'auth.users', confdeltype = 'c') – 2026-12-18.
--
-- Wyjątek: public.explain_usage (limit objaśnień AI, migracja 20261218130000) nie ma klucza obcego do auth.users.
-- Dni poprzednie kasujemy. Licznik z dzisiaj przenosimy do wspólnego „koszyka” usuniętych kont (nil UUID):
-- dzienny limit globalny liczy sumę wszystkich wierszy z dnia, więc samo skasowanie pozwalałoby obejść limit kosztów
-- pętlą „wygeneruj → usuń dane → nowe konto anonimowe”. Koszyk nie wskazuje na żadną osobę.
-- Tabela jest obsługiwana dynamicznie (to_regclass), żeby ta migracja nie zależała od kolejności wdrożenia.

create or replace function public.delete_my_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'delete_my_data: wymagane zalogowanie' using errcode = '28000';
  end if;

  if to_regclass('public.explain_usage') is not null then
    execute $q$
      insert into public.explain_usage as e (user_id, day, generations)
      select '00000000-0000-0000-0000-000000000000'::uuid, u.day, u.generations
        from public.explain_usage u
       where u.user_id = $1
         and u.day = (now() at time zone 'Europe/Warsaw')::date
         and u.generations > 0
      on conflict (user_id, day) do update set generations = e.generations + excluded.generations
    $q$ using uid;
    execute 'delete from public.explain_usage where user_id = $1' using uid;
  end if;

  delete from auth.users where id = uid;
end;
$$;

revoke execute on function public.delete_my_data() from public, anon;
grant execute on function public.delete_my_data() to authenticated;
