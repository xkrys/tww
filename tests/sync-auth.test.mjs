import test from "node:test";
import assert from "node:assert/strict";
import { verifySyncAccess } from "../server/sync-auth.mjs";

function client({ user, userError, role, roleError }) {
  return {
    auth: { getUser: async () => ({ data: { user }, error: userError }) },
    rpc: async (name) => {
      assert.equal(name, "alliance_role");
      return { data: role, error: roleError };
    },
  };
}

test("source sync requires a valid signed-in user", async () => {
  let roleChecked = false;
  const userClient = client({ user: null, userError: new Error("invalid token") });
  userClient.rpc = async () => {
    roleChecked = true;
    return { data: null, error: null };
  };

  assert.deepEqual(await verifySyncAccess(userClient, "invalid"), {
    authorized: false,
    status: 401,
    message: "Sign in is required",
  });
  assert.equal(roleChecked, false);
});

test("members may read data but cannot run provider sync", async () => {
  const result = await verifySyncAccess(client({ user: { id: "member-1" }, role: "member" }), "token");
  assert.deepEqual(result, {
    authorized: false,
    status: 403,
    message: "Council access is required to sync data",
  });
});

test("only council and admins may run provider sync", async () => {
  for (const role of ["council", "admin"]) {
    assert.deepEqual(await verifySyncAccess(client({ user: { id: `${role}-1` }, role }), "token"), {
      authorized: true,
      userId: `${role}-1`,
    });
  }
});
