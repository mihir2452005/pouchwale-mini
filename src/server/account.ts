import "server-only";
import { createHash } from "node:crypto";
import { bridged } from "./bridge";
import { accountView } from "./customer";
import { hasDatabase } from "./db";
import { log } from "./errors";
import { viaV1 } from "./v1-client";

type View = Awaited<ReturnType<typeof accountView>>;

/**
 * What Your orders shows this visitor: read here, or from v1 on the live website. null when there is no backend, or v1
 * can't be reached. At most 12 s, so the page never hangs while v1 wakes: it asks again by itself (LiveOrders).
 */
export async function loadAccount(): Promise<View | null> {
  if (hasDatabase()) return accountView();
  if (!bridged()) return null;
  return viaV1<View>("accountView", [], { setCookie: false, timeoutMs: 12_000 }).catch(err => {
    log("error", "bridge unavailable", { action: "accountView", err: String(err) });
    return null;
  });
}

/** A fingerprint of what the page shows, so an open page can tell that something on it changed. */
export const versionOf = (view: View) => createHash("sha256").update(JSON.stringify(view)).digest("base64url").slice(0, 16);
