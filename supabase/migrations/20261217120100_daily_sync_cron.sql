-- Zadanie dzienne: wywołanie Edge Function daily-sync przez pg_cron + pg_net.
--
-- Adres projektu i klucz secret NIE są w migracji – trzymamy je w Vault. Uruchom raz na każdym
-- środowisku (SQL Editor), poza migracjami:
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<SUPABASE_SECRET_KEY>', 'secret_key');
-- Lokalnie (supabase start) project_url to adres widziany z kontenera bazy, np. http://host.docker.internal:54321
--
-- pg_cron działa w UTC. 05:00 UTC = 06:00 czasu polskiego zimą / 07:00 latem – dane z poprzedniego dnia
-- są wtedy już opublikowane, a powiadomienia przychodzą rano.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'daily-sync',
  '0 5 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/daily-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key')
    ),
    body := jsonb_build_object('trigger', 'cron', 'scheduled_at', now()),
    -- pg_net działa w tle, długi limit nie blokuje crona; krótki mógłby zerwać połączenie w trakcie synchronizacji
    timeout_milliseconds := 150000
  ) as request_id;
  $$
);
