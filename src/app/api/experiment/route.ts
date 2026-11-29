import { cookies } from "next/headers";
import { EVENTS, trackEvent, VISITOR_COOKIE, type ExperimentEvent } from "@/lib/experiment";
import { isVisitorId } from "@/lib/experiment-types";

/* Same-origin relay so the page's CSP stays as tight as it is. Only a random ID and an event name go to Flagsmith. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const event = body?.event as ExperimentEvent | undefined;
  const id = (await cookies()).get(VISITOR_COOKIE)?.value;
  if (!event || !EVENTS.includes(event) || !isVisitorId(id)) return new Response(null, { status: 204 });
  await trackEvent(event, id);
  return new Response(null, { status: 204 });
}
