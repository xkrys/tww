import test from "node:test";
import assert from "node:assert/strict";
import { fetchJeabslistMap, fetchJeabslistMembers, fetchMightPulse } from "../server/sources.mjs";

function fakeFetch(replies, requests) {
  return async (url, options) => {
    requests.push({ url, options });
    const reply = replies.shift();
    assert.ok(reply, "unexpected request");
    return {
      status: reply.status ?? 200,
      ok: (reply.status ?? 200) < 400,
      headers: { get: () => null },
      json: async () => reply.json,
    };
  };
}

test("MightPulse merges follow-ups and preserves pending state", async () => {
  const requests = [];
  const sleeps = [];
  const result = await fetchMightPulse({
    kingdomId: "1", allianceTag: "A B", apiKey: "test-key",
    fetchImpl: fakeFetch([
      { json: { data: { age_seconds: 30, members_pending: 1, retry_after: 3, members: [{ fid: 4, name: "Example", power: 12 }] } } },
      { json: { data: { members_pending: 1, members: [{ fid: 4, coords: { x: 2, y: 3 } }] } } },
      { json: { data: { members_pending: 1, members: [] } } },
      { json: { data: { members_pending: 1, members: [] } } },
    ], requests),
    sleep: async (time) => sleeps.push(time),
  });
  assert.equal(result.pendingCount, 1);
  assert.equal(result.members.length, 1);
  assert.equal(result.members[0].name, "Example");
  assert.equal(result.members[0].ageSeconds, 30);
  assert.deepEqual(result.members[0].coordinates, { x: 2, y: 3 });
  assert.match(requests[0].url, /A%20B/);
  assert.equal(requests[0].options.headers.Authorization, "Bearer test-key");
  assert.ok(requests.every(({ url }) => !url.includes("test-key")));
  assert.deepEqual(sleeps, [3000, 10000, 10000]);
});

test("Jeabslist retries transient responses and normalizes roster", async () => {
  const requests = [], sleeps = [];
  const result = await fetchJeabslistMembers({
    kingdomId: "1", allianceId: "2", apiKey: "test-key",
    fetchImpl: fakeFetch([
      { status: 429, json: { retry_after_sec: 4 } },
      { json: { data: { members: [{ id: 8, name: "Example", power: 25 }, { name: "No id" }] } } },
    ], requests),
    sleep: async (time) => sleeps.push(time),
  });
  assert.deepEqual(sleeps, [4000]);
  assert.equal(result.members.length, 1);
  assert.equal(result.members[0].id, "8");
  assert.equal(result.members[0].power, 25);
});

test("map polling retains freshness and truncation flags", async () => {
  const requests = [];
  const result = await fetchJeabslistMap({
    kingdomId: "1", x: 3, y: 4, radius: 5, apiKey: "test-key", refresh: true,
    fetchImpl: fakeFetch([
      { json: { refreshing: true, retry_after_sec: 2 } },
      { json: { refreshing: false, observed_at: "2026-01-01", truncated: true, entities: [{ type: "city" }] } },
    ], requests),
    sleep: async () => {},
  });
  assert.equal(result.truncated, true);
  assert.equal(result.refreshing, false);
  assert.equal(result.entities.length, 1);
  assert.match(requests[0].url, /refresh=1/);
  assert.match(requests[1].url, /cached=1/);
  await assert.rejects(() => fetchJeabslistMap({ kingdomId: "1", x: 3, y: 4, radius: 31, apiKey: "test-key" }), /radius/);
});

test("source failures do not expose credentials or response bodies", async () => {
  await assert.rejects(
    () => fetchJeabslistMembers({
      kingdomId: "1", allianceId: "2", apiKey: "secret-test-key",
      fetchImpl: fakeFetch([{ status: 403, json: { error: "secret-test-key" } }], []),
    }),
    (error) => error.message === "Source request failed (HTTP 403)",
  );
});
