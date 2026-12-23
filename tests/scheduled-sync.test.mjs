import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("provider sync is scheduled at midnight and noon UTC using Vault credentials", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema cron;
      create schema vault;
      create schema extensions;
      create table cron.job (jobname text, schedule text, command text);
      create table vault.decrypted_secrets (name text, decrypted_secret text);
      create table public.test_http (status integer, requests integer default 0);
      insert into public.test_http (status) values (200);
      create type extensions.http_header as (field text, value text);
      create type extensions.http_request as (method text, uri text, headers extensions.http_header[], content_type text, content text);
      create type extensions.http_response as (status integer, content_type text, headers extensions.http_header[], content text);
      create function extensions.http_header(text, text) returns extensions.http_header
        language sql as $$ select row($1, $2)::extensions.http_header $$;
      create function extensions.http_reset_curlopt() returns boolean language sql as $$ select true $$;
      create function extensions.http_set_curlopt(text, text) returns boolean language sql as $$ select true $$;
      create function extensions.http(extensions.http_request) returns extensions.http_response language plpgsql as $$
      declare result integer;
      begin
        update public.test_http set requests = requests + 1 returning status into result;
        return row(result, 'application/json', null, '{}')::extensions.http_response;
      end $$;
      insert into vault.decrypted_secrets values
        ('tww_project_url', 'https://example.supabase.co'),
        ('tww_sync_automation_key', 'test-only-secret');
      create function cron.schedule(job_name text, cron_schedule text, job_command text)
      returns bigint language sql as $$
        insert into cron.job values (job_name, cron_schedule, job_command) returning 1::bigint
      $$;
    `);
    const schedule = await readFile(new URL("../supabase/schedules/sync-sources.sql", import.meta.url), "utf8");
    await db.exec("delete from vault.decrypted_secrets where name = 'tww_sync_automation_key'");
    await assert.rejects(() => db.exec(schedule), /Configure tww_project_url and tww_sync_automation_key/);
    assert.equal((await db.query("select count(*) as count from cron.job")).rows[0].count, 0);
    await db.exec("insert into vault.decrypted_secrets values ('tww_sync_automation_key', 'test-only-secret')");
    await db.exec(schedule);
    const { rows } = await db.query("select jobname, schedule, command from cron.job");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].jobname, "tww-provider-sync");
    assert.equal(rows[0].schedule, "0 0,12 * * *");
    assert.match(rows[0].command, /vault\.decrypted_secrets/);
    assert.doesNotMatch(rows[0].command, /test-only-secret/);
    assert.match(rows[0].command, /\/functions\/v1\/scheduled-sync/);
    assert.doesNotMatch(rows[0].command, /net\.http_post/);
    await db.exec(rows[0].command);
    assert.equal((await db.query("select requests from public.test_http")).rows[0].requests, 1);
    await db.exec("update public.test_http set status = 502");
    await assert.rejects(() => db.exec(rows[0].command), /HTTP 502/);
  } finally {
    await db.close();
  }
});
