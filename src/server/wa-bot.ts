import "server-only";

/**
 * The calls to our WhatsApp bot, which sends the shop's messages through its WATI account (Admin → Customer updates has
 * its address and key). The bot keeps a message by its id, so handing the same one over twice sends it once.
 */

export type BotMessage = { id: string; phone: string; template: string; language: string; params: Record<string, string>; expires_at: string };
export type BotLogin = { url: string; key: string };
export type BotReport = { id: string; state: string; error: string | null };
type Answer<T> = { ok: true; body: T } | { ok: false; retry: boolean; error: string };

export const UNREACHED = "The bot could not be reached.";

async function call<T>({ url, key }: BotLogin, path: string, data?: object, ms = 15_000): Promise<Answer<T>> {
  let res: Response, body: { detail?: unknown } | null;
  try {
    res = await fetch(`${url}/api/shop/${path}`, {
      method: data ? "POST" : "GET", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: data && JSON.stringify(data), signal: AbortSignal.timeout(ms), redirect: "error", cache: "no-store",
    });
    body = await res.json().catch(() => null);
  } catch {
    return { ok: false, retry: true, error: UNREACHED };
  }
  if (res.ok && body) return { ok: true, body: body as T };
  const why = typeof body?.detail === "string" ? body.detail.slice(0, 300) : "";
  if (res.status === 401) return { ok: false, retry: false, error: "The bot did not accept the key." };
  if (res.status === 404) return { ok: false, retry: false, error: "There is no WhatsApp bot at that address." };
  if (res.ok || res.status === 429 || res.status >= 500) return { ok: false, retry: true, error: why || UNREACHED };
  return { ok: false, retry: false, error: why || `The bot refused the message (${res.status}).` };
}

export const handToBot = (login: BotLogin, m: BotMessage) => call<{ state: string; error?: string | null }>(login, "messages", m);
export const askBot = (login: BotLogin, ids: string[]) => call<{ messages: BotReport[] }>(login, "messages/status", { ids });
export const pingBot = (login: BotLogin) => call<{ audience: string; wati: boolean }>(login, "ping");
