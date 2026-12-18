-- Etap 5: „Usuń moje dane” (RODO art. 17) – wywoływane z aplikacji (ekran „O aplikacji”):
--   supabase.rpc('delete_my_data')  → potem wylogowanie lokalne i nowa sesja anonimowa.
--
-- Usuwamy użytkownika z auth.users. Kaskady (on delete cascade) usuwają resztę:
--   public.user_topics, public.user_watched_acts, public.user_watched_processes, public.push_tokens,
--   public.notification_pushes (→ public.push_tickets kaskadą po push_id), public.notification_log,
--   a w schemacie auth: identities, sessions (→ refresh_tokens), mfa_*, one_time_tokens itd.
-- Sprawdzone lokalnie zapytaniem o pg_constraint (confrelid = 'auth.users', confdeltype = 'c') – 2026-12-18.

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

  delete from auth.users where id = uid;
end;
$$;

revoke execute on function public.delete_my_data() from public, anon;
grant execute on function public.delete_my_data() to authenticated;
