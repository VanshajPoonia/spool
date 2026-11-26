/* Tells the server a test event happened, once per browser tab. Spool's server ignores it unless the visitor is in the test. */
export function trackExperiment(event: "board_opened" | "token_connected") {
  const key = `spool:exp:${event}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    return;
  }
  void fetch("/api/experiment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event }),
    keepalive: true,
  }).catch(() => undefined);
}
