import "server-only";
import { clientIpFrom } from "./client-ip";
import { limit } from "./limits";

/**
 * Keeps the site up when far too many requests arrive. Counted in this server's memory (a database query per page would
 * be the slow part), so it works on the live website too.
 *  1. One internet connection gets PAGES_PER_VISITOR pages and data calls a minute. Many phones share one connection on
 *     mobile networks, so this is far above what people need.
 *  2. When the server itself falls behind, new page visits get a tiny "busy" page that tries again by itself, so that
 *     the people already ordering get through and the server doesn't run out of memory.
 */
const TICK_MS = 250, MIN_ROOM = 8, MAX_ROOM = 100, MAX_SEEN = 50_000;
type State = { minute: number; seen: Map<string, number>; /** new visits let in per tick, and used in this one */ room: number; used: number; lateInARow: number; timer?: ReturnType<typeof setInterval> };
const g = globalThis as unknown as { __pwmFlood?: State };
const state: State = (g.__pwmFlood ??= { minute: 0, seen: new Map(), room: MAX_ROOM, used: 0, lateInARow: 0 });

/**
 * Finds out by itself how many new visits this server can take: a timer that fires late means work is piling up, so
 * half as many are let in; on time, a few more again. No guess about the server's size is needed.
 */
function startWatching() {
  let due = Date.now() + TICK_MS;
  state.timer = setInterval(() => {
    const late = Date.now() - due > limit("BUSY_AFTER_MS");
    due = Date.now() + TICK_MS;
    // one late tick is a hiccup (starting up, tidying memory); late again and again is a flood
    state.lateInARow = late ? state.lateInARow + 1 : 0;
    if (!late) state.room = Math.min(MAX_ROOM, state.room + 5);
    else if (state.lateInARow > 1) state.room = Math.max(MIN_ROOM, Math.floor(state.room / 2));
    state.used = 0;
  }, TICK_MS);
  state.timer.unref();
}

/** True when this connection has used up its minute. `times`: how many times the normal allowance it gets. */
export function tooManyCalls(headers: Headers, times = 1) {
  const minute = Math.floor(Date.now() / 60_000);
  if (state.minute !== minute) { state.minute = minute; state.seen = new Map(); }
  const ip = clientIpFrom(headers), n = (state.seen.get(ip) ?? 0) + 1;
  // a flood from very many addresses must not fill the memory with counters: "busy" below handles that one
  if (n > 1 || state.seen.size < MAX_SEEN) state.seen.set(ip, n);
  return n > limit("PAGES_PER_VISITOR") * times;
}

/** True when this new visit should wait, because the server already has as many as it can take right now. */
export function overloaded() {
  if (!state.timer) startWatching();
  return ++state.used > state.room;
}

/** The smallest useful answer: a few hundred bytes, no database, no page code. */
export function busyPage(status: 429 | 503, seconds: number) {
  const words = status === 503 ? "Lots of people are here right now. This page opens by itself in a few seconds." : "Too many requests from your connection. This page tries again in a minute.";
  return new Response(`<!doctype html><html lang="en-IN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="${seconds}"><title>One moment</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;background:#F3E33F;color:#111;font:700 20px/1.4 system-ui,sans-serif;text-align:center;padding:24px"><h1 style="margin:0 0 12px;font-size:40px">One moment</h1><p style="margin:0">${words}</p></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "retry-after": String(seconds), "cache-control": "no-store" } });
}
