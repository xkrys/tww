import { makeScheduledSyncHandler } from "../_shared/scheduled-handler.ts";
import { syncProviderData } from "../_shared/sync-provider.ts";

Deno.serve(makeScheduledSyncHandler(syncProviderData));
