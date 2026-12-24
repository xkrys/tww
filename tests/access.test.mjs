import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

test("database requires a Discord identity and assigned role for private access", async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const admin = "00000000-0000-0000-0000-000000000001";
  const council = "00000000-0000-0000-0000-000000000002";
  const member = "00000000-0000-0000-0000-000000000003";
  const stranger = "00000000-0000-0000-0000-000000000004";
  const applicant = "00000000-0000-0000-0000-000000000005";

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key);
      create table auth.identities (user_id uuid references auth.users(id), provider text, provider_id text, identity_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
      grant execute on function auth.jwt() to authenticated;
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/202612230001_access.sql", import.meta.url), "utf8"));
    for (const id of [admin, council, member, stranger, applicant]) {
      await db.query("insert into auth.users values ($1)", [id]);
      await db.query("insert into auth.identities values ($1, 'discord', $2, $3)", [id, `discord-${id}`, JSON.stringify({ name: "Discord user" })]);
    }
    await db.query(
      "insert into alliance_private.roles values ($1, 'admin'), ($2, 'council'), ($3, 'member'), ($4, 'member')",
      [admin, council, member, applicant],
    );
    await db.query("insert into alliance_private.member_password (password_hash) values ('legacy-hash')");
    await db.query(
      "insert into alliance_private.member_grants (user_id, expires_at) values ($1, now() + interval '1 day'), ($2, now() + interval '1 day')",
      [member, stranger],
    );
    await db.query("insert into public.alliance_events (title, starts_at) values ('Event', now())");
    await db.query("insert into public.alliance_planning (title) values ('Plan')");
    await db.query("insert into public.alliance_roster (id, governor_name, source) values ('7', 'Example', 'test'), ('8', 'Other', 'test')");
    await db.query("insert into public.alliance_hive_entities (id, entity_type, x, y) values ('city:7', 'city', 2, 3)");
    await db.query("insert into public.alliance_hive_assignments (player_id, governor_name, assigned_x, assigned_y) values ('7', 'Example', 4, 5)");
    await db.query("insert into public.alliance_records (record_date, trap, podium, governor_name, damage) values ('2026-01-01', 'BT #1', 1, 'Example', 100)");
    await db.query("insert into public.alliance_player_links (user_id, player_id) values ($1, '7')", [member]);

    const appTables = [
      "alliance_events",
      "alliance_planning",
      "alliance_roster",
      "alliance_hive_entities",
      "alliance_hive_assignments",
      "alliance_records",
      "alliance_player_links",
    ];
    const tableCounts = async (tables) => Object.fromEntries(await Promise.all(
      tables.map(async (table) => [
        table,
        Number((await db.query(`select count(*) as count from public.${table}`)).rows[0].count),
      ]),
    ));
    const appCountsBefore = await tableCounts(appTables);
    const roleCountBefore = Number((await db.query("select count(*) as count from alliance_private.roles")).rows[0].count);
    const legacyCountsBefore = {
      passwords: Number((await db.query("select count(*) as count from alliance_private.member_password")).rows[0].count),
      grants: Number((await db.query("select count(*) as count from alliance_private.member_grants")).rows[0].count),
    };

    await db.exec(await readFile(new URL("../supabase/migrations/202612230002_require_discord_provider.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../supabase/migrations/202612240001_member_link_requests.sql", import.meta.url), "utf8"));

    assert.deepEqual(await tableCounts(appTables), appCountsBefore);
    assert.equal(Number((await db.query("select count(*) as count from alliance_private.roles")).rows[0].count), roleCountBefore);
    assert.equal(Number((await db.query("select count(*) as count from alliance_private.member_password")).rows[0].count), legacyCountsBefore.passwords);
    assert.equal(Number((await db.query("select count(*) as count from alliance_private.member_grants")).rows[0].count), legacyCountsBefore.grants);
    assert.equal((await db.query("select role from alliance_private.roles where user_id = $1", [admin])).rows[0].role, "admin");
    assert.equal((await db.query("select to_regprocedure('public.unlock_alliance(text)') as fn")).rows[0].fn, null);
    assert.equal((await db.query("select to_regprocedure('public.change_alliance_password(text)') as fn")).rows[0].fn, null);

    async function as(id, provider = id ? "discord" : null) {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id ?? ""]);
      await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({
        sub: id,
        app_metadata: { provider },
      })]);
      await db.exec(`set role ${id ? "authenticated" : "anon"}`);
    }
    const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];
    const denied = async (sql, params = []) => assert.rejects(() => db.query(sql, params), { code: "42501" });

    await db.query("delete from alliance_private.member_grants where user_id = $1", [member]);

    await as(null);
    await denied("select * from public.alliance_roster");
    await denied("select public.alliance_role()");
    await denied("select * from alliance_private.member_grants");

    await as(admin, "email");
    assert.equal(await scalar("select public.alliance_role()"), null);
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_events"), 0);

    await as(admin);
    assert.equal(await scalar("select public.alliance_role()"), "admin");
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 2);
    await assert.rejects(() => db.query("select public.set_alliance_role($1, 'member')", [admin]), /Cannot remove the last admin/);

    await as(member);
    assert.equal(await scalar("select public.alliance_role()"), "member");
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 2);
    assert.equal(await scalar("select count(*) from public.alliance_events"), 1);
    assert.equal(await scalar("select count(*) from public.alliance_planning"), 0);
    assert.equal(await scalar("select player_id from public.alliance_player_links where user_id = $1", [member]), "7");
    await denied("insert into public.alliance_events (title, starts_at) values ('Bad', now())");
    await denied("insert into public.alliance_roster (id, governor_name, source) values ('9', 'Bad', 'test')");
    await denied("select public.set_alliance_role($1, 'member')", [stranger]);

    await as(stranger);
    assert.equal(await scalar("select public.alliance_role()"), null);
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 0);
    assert.equal(await scalar("select count(*) from public.alliance_events"), 0);
    await denied("select public.request_player_link('8')");
    await denied("select * from public.pending_player_link_requests()");

    await db.exec("reset role");
    await db.query("insert into public.alliance_roster (id, governor_name, source) values ('10', 'Another', 'test')");
    await as(applicant, "email");
    await denied("select public.request_player_link('8')");
    await as(applicant);
    await assert.rejects(() => db.query("select public.request_player_link('7')"), /already linked/);
    await db.query("select public.request_player_link('8')");
    assert.equal(await scalar("select status from public.my_player_link_request()"), "pending");
    assert.equal(await scalar("select count(*) from public.alliance_player_links"), 0);
    await denied("insert into public.alliance_player_links (user_id, player_id) values ($1, '8')", [applicant]);
    await denied("select * from public.pending_player_link_requests()");
    await denied("select public.review_player_link_request($1, '8', true)", [applicant]);

    await as(council);
    assert.equal(await scalar("select public.alliance_role()"), "council");
    assert.equal(await scalar("select count(*) from public.alliance_planning"), 1);
    await db.query("insert into public.alliance_events (title, starts_at) values ('Council event', now())");
    await db.query("select public.set_alliance_role($1, 'member')", [stranger]);
    await denied("select public.set_alliance_role($1, 'admin')", [stranger]);
    await denied("select public.set_alliance_role($1, 'member')", [admin]);
    assert.equal(await scalar("select count(*) from public.pending_player_link_requests()"), 1);
    await as(applicant);
    await db.query("select public.request_player_link('10')");
    await as(council);
    await assert.rejects(() => db.query("select public.review_player_link_request($1, '8', true)", [applicant]), /Request changed/);
    await as(applicant);
    assert.equal(await scalar("select count(*) from public.alliance_player_links"), 0);
    await db.query("select public.request_player_link('8')");
    await as(council);
    await db.query("select public.review_player_link_request($1, '8', false)", [applicant]);
    await as(applicant);
    assert.equal(await scalar("select status from public.my_player_link_request()"), "rejected");
    await db.query("select public.request_player_link('8')");
    await as(council);
    await db.query("select public.review_player_link_request($1, '8', true)", [applicant]);
    const staffUpdate = await db.query("update public.alliance_player_links set player_id = '10' where user_id = $1", [applicant]);
    assert.equal(staffUpdate.affectedRows, 1);
    await db.query("update public.alliance_player_links set player_id = '8' where user_id = $1", [applicant]);
    await as(applicant);
    assert.equal(await scalar("select player_id from public.alliance_player_links"), "8");
    await assert.rejects(() => db.query("select public.request_player_link('8')"), /already linked/);

    await as(stranger);
    assert.equal(await scalar("select public.alliance_role()"), "member");
    assert.equal(await scalar("select count(*) from public.alliance_roster"), 3);
    assert.equal(await scalar("select count(*) from public.alliance_events"), 2);
    assert.equal(await scalar("select count(*) from public.alliance_player_links"), 0);
    await denied("select * from alliance_private.member_grants");

    await db.exec("reset role");
    await db.query("insert into public.alliance_roster (id, governor_name, source) values ('9', 'Admin member', 'test')");
    await as(admin);
    await denied("insert into public.alliance_player_links (user_id, player_id) values ($1, '9')", [admin]);
    await db.query("select public.request_player_link('9')");
    await denied("select public.review_player_link_request($1, '9', true)", [admin]);
    assert.equal(await scalar("select count(*) from public.alliance_player_links where user_id = $1", [admin]), 0);
    await as(council);
    await db.query("select public.review_player_link_request($1, '9', true)", [admin]);
    await as(admin);
    assert.equal(await scalar("select player_id from public.alliance_player_links where user_id = $1", [admin]), "9");
    assert.equal(await scalar("select public.alliance_role()"), "admin");
    const selfUpdate = await db.query("update public.alliance_player_links set player_id = '7' where user_id = $1", [admin]);
    assert.equal(selfUpdate.affectedRows, 0);
  } finally {
    await db.close();
  }
});
