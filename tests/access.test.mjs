import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

test("database enforces member, council and admin boundaries", async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const admin = "00000000-0000-0000-0000-000000000001";
  const council = "00000000-0000-0000-0000-000000000002";
  const member = "00000000-0000-0000-0000-000000000003";
  const stranger = "00000000-0000-0000-0000-000000000004";
  const password = "example-test-password-only";
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key);
      create table auth.identities (user_id uuid references auth.users(id), provider text);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/202612230001_access.sql", import.meta.url), "utf8"));
    for (const id of [admin, council, member, stranger]) {
      await db.query("insert into auth.users values ($1)", [id]);
    }
    for (const id of [admin, council, stranger]) {
      await db.query("insert into auth.identities values ($1, 'discord')", [id]);
    }
    await db.query("insert into alliance_private.roles values ($1, 'admin'), ($2, 'council')", [admin, council]);
    await db.query("insert into public.alliance_roster (id, governor_name, source) values ('7', 'Example', 'test')");
    await db.query("insert into public.alliance_roster (id, governor_name, source) values ('8', 'Other', 'test')");
    await db.query("insert into public.alliance_hive_entities (id, entity_type, x, y) values ('city:7', 'city', 2, 3)");
    await db.query("insert into public.alliance_hive_assignments (player_id, governor_name, assigned_x, assigned_y) values ('7', 'Example', 4, 5)");
    await db.query("insert into public.alliance_records (record_date, trap, podium, governor_name, damage) values ('2026-01-01', 'BT #1', 1, 'Example', 100)");
    await db.query("insert into public.alliance_player_links (user_id, player_id) values ($1, '7')", [member]);

    async function as(id) {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id ?? ""]);
      await db.exec(`set role ${id ? "authenticated" : "anon"}`);
    }
    const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];
    const denied = async (sql, params = []) => assert.rejects(() => db.query(sql, params), { code: "42501" });

    await as(null);
    await denied("select * from public.alliance_events");
    await denied("select * from public.alliance_roster");
    await denied("select * from public.alliance_hive_entities");
    await denied("select * from public.alliance_hive_assignments");
    await denied("select * from public.alliance_records");
    await denied("select * from public.alliance_player_links");
    await denied("select public.unlock_alliance($1)", [password]);

    await as(admin);
    await db.query("select public.change_alliance_password($1)", [password]);
    await db.query("insert into public.alliance_events (title, starts_at) values ('Event', now())");
    await db.query("insert into public.alliance_planning (title) values ('Plan')");
    assert.equal(await scalar("select public.alliance_role()"), "admin");

    await as(stranger);
    assert.equal(await scalar("select count(*) from public.alliance_events"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_hive_entities"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_hive_assignments"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_records"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_player_links"), 0);
    assert.equal(await scalar("select public.alliance_role()"), null);
    await denied("select public.set_alliance_role($1, 'admin')", [stranger]);

    await as(member);
    assert.equal(await scalar("select count(*) from public.alliance_player_links"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 0);
    assert.equal(await scalar("select public.unlock_alliance($1)", ["incorrect"]), false);
    assert.equal(await scalar("select public.unlock_alliance($1)", [password]), true);
    assert.equal(await scalar("select public.alliance_role()"), "member");
    assert.equal(await scalar("select count(*) from public.alliance_events"), 1);
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 2);
    assert.equal(await scalar("select count(*) from public.alliance_hive_entities"), 1);
    assert.equal(await scalar("select count(*) from public.alliance_hive_assignments"), 1);
    assert.equal(await scalar("select count(*) from public.alliance_records"), 1);
    assert.equal(await scalar("select player_id from public.alliance_player_links where user_id = $1", [member]), "7");
    assert.equal(await scalar("select count(*) from public.alliance_planning"), 0);
    await denied("insert into public.alliance_events (title, starts_at) values ('Bad', now())");
    await denied("insert into public.alliance_roster (id, governor_name, source) values ('8', 'Bad', 'test')");
    await denied("insert into public.alliance_player_links (user_id, player_id) values ($1, '8')", [member]);
    await denied("select public.change_alliance_password($1)", ["another-example-password"]);

    await as(council);
    assert.equal(await scalar("select count(*) from public.alliance_planning"), 1);
    await db.query("insert into public.alliance_events (title, starts_at) values ('Council event', now())");
    await db.query("select public.set_alliance_role($1, 'member')", [stranger]);
    await db.query("insert into public.alliance_player_links (user_id, player_id) values ($1, '8')", [stranger]);
    await denied("select public.set_alliance_role($1, 'admin')", [stranger]);
    await denied("select public.set_alliance_role($1, 'member')", [admin]);
    await denied("select public.change_alliance_password($1)", ["another-example-password"]);
    await as(stranger);
    assert.equal(await scalar("select public.alliance_role()"), null);
    assert.equal(await scalar("select count(*) from public.alliance_player_links"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 0);
    assert.equal(await scalar("select public.unlock_alliance($1)", [password]), true);
    assert.equal(await scalar("select player_id from public.alliance_player_links where user_id = $1", [stranger]), "8");
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 2);

    await as(member);
    assert.equal(await scalar("select count(*) from public.alliance_player_links"), 1);

    await as(admin);
    await assert.rejects(() => db.query("select public.set_alliance_role($1, 'member')", [admin]), /last admin/);
    await db.query("select public.change_alliance_password($1)", ["another-example-password"]);
    await as(member);
    assert.equal(await scalar("select public.alliance_role()"), null);
    assert.equal(await scalar("select count(*) from public.alliance_events"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 0);
    for (let attempt = 0; attempt < 8; attempt++) {
      assert.equal(await scalar("select public.unlock_alliance($1)", ["incorrect"]), false);
    }
    assert.equal(await scalar("select public.unlock_alliance($1)", ["another-example-password"]), false);
    await db.exec("reset role");
    await db.exec("update alliance_private.member_password set locked_until = now() - interval '1 second'");
    await as(member);
    assert.equal(await scalar("select public.unlock_alliance($1)", ["another-example-password"]), true);
  } finally {
    await db.close();
  }
});
