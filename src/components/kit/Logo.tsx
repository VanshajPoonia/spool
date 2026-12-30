/** The spool with its loose thread. The word Spool always stands next to it, so it has no name of its own. */
export function Logo({ size = 28 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/icon.png" alt="" width={size} height={size} />;
}
