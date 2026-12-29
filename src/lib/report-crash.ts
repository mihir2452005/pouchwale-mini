/** Tells the server's log that a page broke in this browser. Never throws, and nobody waits for it. */
export function reportCrash(error: Error & { digest?: string }) {
  fetch("/api/v1/crash", {
    method: "POST", keepalive: true, headers: { "content-type": "application/json" },
    // the path only: a query can hold personal details
    body: JSON.stringify({ page: location.pathname, message: String(error?.message).slice(0, 300), stack: String(error?.stack ?? "").slice(0, 2000), digest: error?.digest }),
  }).catch(() => {});
}
