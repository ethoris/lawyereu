-- Kolejka przetwarzania (process-queue) co 2 minuty: jeden akt i jeden projekt ustawy na wywołanie.
-- Przy pustej kolejce wywołanie kończy się po dwóch zapytaniach do bazy. Sekrety w Vault – jak w daily-sync.

select cron.schedule(
  'process-queue',
  '*/2 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key')
    ),
    body := jsonb_build_object('trigger', 'cron', 'scheduled_at', now()),
    timeout_milliseconds := 150000
  ) as request_id;
  $$
);
