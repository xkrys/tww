/** @returns {Promise<{authorized: true, userId: string} | {authorized: false, status: number, message: string}>} */
export async function verifySyncAccess(userClient, accessToken) {
  const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
  if (userError || !userData.user) {
    return { authorized: false, status: 401, message: "Sign in is required" };
  }

  const { data: role, error: roleError } = await userClient.rpc("alliance_role");
  if (roleError) {
    return { authorized: false, status: 503, message: "Unable to verify alliance access" };
  }
  if (role !== "admin" && role !== "council") {
    return { authorized: false, status: 403, message: "Council access is required to sync data" };
  }

  return { authorized: true, userId: userData.user.id };
}
