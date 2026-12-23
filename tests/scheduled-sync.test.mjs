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
      create table cron.job (jobname text, schedule text, command text);
      create table vault.decrypted_secrets (name text, decrypted_secret text);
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
  } finally {
    await db.close();
  }
});
