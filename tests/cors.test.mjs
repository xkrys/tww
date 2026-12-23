import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedOrigin, preflightResponse } from "../server/cors.mjs";

test("Supabase function preflight allows x-client-info from local Vite origins", () => {
  for (const origin of ["http://localhost:5173", "http://127.0.0.1:5173"]) {
    const response = preflightResponse(origin);
    const headers = response.headers.get("Access-Control-Allow-Headers")
      .split(",")
      .map((header) => header.trim().toLowerCase());

    assert.equal(response.status, 204);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
    assert.ok(headers.includes("x-client-info"));
    assert.ok(headers.includes("authorization"));
    assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
  }
});

test("Supabase function preflight preserves the configured local preview origin", () => {
  const response = preflightResponse("http://127.0.0.1:8000");

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "http://127.0.0.1:8000");
  assert.equal(isAllowedOrigin("http://127.0.0.1:8000"), true);
});

test("Supabase function does not allow browser origins outside its allowlist", () => {
  const origin = "https://untrusted.example";
  const response = preflightResponse(origin);

  assert.equal(isAllowedOrigin(origin), false);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});
