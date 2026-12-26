import "server-only";
import { after } from "next/server";
import { log } from "./errors";

/**
 * Work that follows an order (emails, the order PDF, WhatsApp) and that no customer waits for. It runs after the
 * answer has gone out, a few jobs at a time. Without the queue a rush of orders started hundreds of these jobs at
 * once: they took every database connection and the processor, so the next customers' payment checks timed out and
 * the emails themselves were lost. Jobs start in the order they came.
 */
const AT_ONCE = 3;
/** A job that hangs gives its place to the next one after this long (it may still finish by itself). */
const LONGEST_MS = 120_000;

type Queue = { running: number; waiting: (() => void)[] };
const g = globalThis as unknown as { __pwmInTurn?: Queue };

export async function inTurn(job: () => Promise<unknown>) {
  const q = (g.__pwmInTurn ??= { running: 0, waiting: [] });
  if (q.running < AT_ONCE) q.running++;
  else await new Promise<void>(go => q.waiting.push(go)); // the job that ends hands its place over
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([job(), new Promise(done => { timer = setTimeout(done, LONGEST_MS); })]);
  } catch (err) {
    log("error", "a job after an order failed", { err: String(err) });
  } finally {
    clearTimeout(timer);
    const next = q.waiting.shift();
    if (next) next();
    else q.running--;
  }
}

/** after(), in turn with the other jobs. */
export const afterInTurn = (job: () => Promise<unknown>) => after(() => inTurn(job));
