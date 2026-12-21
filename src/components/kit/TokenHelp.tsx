import { CLASSIC_TOKEN_URL, FINE_GRAINED_TOKEN_URL } from "@/lib/token";

/* How to make a token that can only read. Sits inside each form's own help paragraph. */
export function TokenHelp() {
  return (
    <>
      For public repos, make a{" "}
      <a href={CLASSIC_TOKEN_URL} target="_blank" rel="noreferrer">
        classic token
      </a>{" "}
      and leave every scope unticked. For private repos, make a{" "}
      <a href={FINE_GRAINED_TOKEN_URL} target="_blank" rel="noreferrer">
        fine-grained token
      </a>{" "}
      and choose the repos. The link fills in read-only permissions. That token covers one account or organisation,
      and some organisations have to approve it first.
    </>
  );
}
