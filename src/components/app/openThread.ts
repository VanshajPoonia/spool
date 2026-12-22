export const OPEN_THREAD = "spool:thread";

/* A push to the page you are on fires no hashchange, so on the board the thread is handed over directly. */
export function openThread(id: string, push: (href: string) => void) {
  if (window.location.pathname === "/board") window.dispatchEvent(new CustomEvent(OPEN_THREAD, { detail: id }));
  else push(`/board#thread=${encodeURIComponent(id)}`);
}
