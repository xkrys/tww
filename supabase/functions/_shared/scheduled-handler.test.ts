import { makeScheduledSyncHandler } from "./scheduled-handler.ts";

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

Deno.test("scheduled sync requires its automation secret and reports failures", async () => {
  Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
  Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({
    default: "sb_secret_default_test_only",
    automations: "sb_secret_test_only",
  }));
  Deno.env.set("SUPABASE_PUBLISHABLE_KEYS", JSON.stringify({ default: "sb_publishable_test_only" }));
  let runs = 0;
  const handler = makeScheduledSyncHandler(async () => {
    runs++;
    throw new Error("provider unavailable");
  });

  const missing = await handler(new Request("https://example.test", { method: "POST" }));
  assert(missing.status === 401, `missing secret returned ${missing.status}`);
  const invalid = await handler(new Request("https://example.test", {
    method: "POST", headers: { apikey: "sb_publishable_test_only" },
  }));
  assert(invalid.status === 401, `invalid secret returned ${invalid.status}`);
  assert(runs === 0, "unauthorized requests invoked the provider sync");

  const valid = await handler(new Request("https://example.test", {
    method: "POST", headers: { apikey: "sb_secret_test_only" },
  }));
  assert(valid.status === 502, `provider failure returned ${valid.status}: ${await valid.text()}`);
  assert(runs === 1, "authorized request did not invoke the provider sync");

  const successful = makeScheduledSyncHandler(async () => ({ rosterCount: 2 }));
  const result = await successful(new Request("https://example.test", {
    method: "POST", headers: { apikey: "sb_secret_test_only" },
  }));
  assert(result.status === 200, `successful sync returned ${result.status}`);
  assert((await result.json()).rosterCount === 2, "successful sync result was not returned");
});
