do $$
begin
  if coalesce(current_setting('cron.timezone', true), 'GMT') not in ('GMT', 'UTC', 'Etc/UTC') then
    raise exception 'The cron scheduler must use UTC';
  end if;
  if (select count(distinct name) from vault.decrypted_secrets
      where name in ('tww_project_url', 'tww_sync_automation_key')
        and decrypted_secret is not null and length(decrypted_secret) > 0) <> 2 then
    raise exception 'Configure tww_project_url and tww_sync_automation_key in Vault first';
  end if;
end
$$;

select cron.schedule(
  'tww-provider-sync',
  '0 0,12 * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'tww_project_url')
        || '/functions/v1/scheduled-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'tww_sync_automation_key')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);
