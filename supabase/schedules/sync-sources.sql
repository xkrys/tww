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
    set statement_timeout = '310s';
    do $sync$
    declare
      response_status integer;
    begin
      perform extensions.http_reset_curlopt();
      if not extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '300000') then
        raise exception 'Could not configure sync request timeout';
      end if;
      select status into response_status
      from extensions.http((
        'POST',
        (select decrypted_secret from vault.decrypted_secrets where name = 'tww_project_url')
          || '/functions/v1/scheduled-sync',
        array[extensions.http_header(
          'apikey',
          (select decrypted_secret from vault.decrypted_secrets where name = 'tww_sync_automation_key')
        )],
        'application/json',
        '{}'
      )::extensions.http_request);
      perform extensions.http_reset_curlopt();
      if response_status is null or response_status < 200 or response_status >= 300 then
        raise exception 'Scheduled provider sync failed with HTTP %', response_status;
      end if;
    end
    $sync$;
  $job$
);
