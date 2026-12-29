/** Tells the server's log that a page broke in this browser. Never throws, and nobody waits for it. */
export function reportCrash(error: Error & { digest?: string }) {
  fetch("/api/v1/crash", {
    method: "POST", keepalive: true, headers: { "content-type": "application/json" },
    // the path only: a query can hold personal details
    body: JSON.stringify({ page: location.pathname, message: String(error?.message).slice(0, 300), stack: String(error?.stack ?? "").slice(0, 2000), digest: error?.digest }),
  }).catch(() => {});
}

const RELOADED = "pwm-crash-reload";

/**
 * A shop page broke: says so, and loads the page afresh, once a minute at most. That mends a page whose code is partly from
 * before an update of the site; trying again without loading can't. Not over an open payment window.
 */
export function recoverFromCrash(error: Error & { digest?: string }) {
  reportCrash(error);
  try {
    if (window.top !== window.self || document.querySelector(".razorpay-container")) return;
    if (Date.now() - Number(sessionStorage.getItem(RELOADED)) < 60_000) return;
    sessionStorage.setItem(RELOADED, String(Date.now()));
    location.reload();
  } catch { /* the browser keeps nothing: the button on the page still reloads */ }
}
