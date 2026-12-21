import type { NextRequest } from "next/server";
import { discover } from "@/lib/programs";
import { pickKnown, SERVER_TOPICS } from "@/lib/topics";

export async function GET(request: NextRequest) {
  const topics = pickKnown(request.nextUrl.searchParams.get("topics"), SERVER_TOPICS, 4);
  if (!topics.length) return Response.json({ error: "No topic Spool searches for. Try ?topics=rust,cli" }, { status: 400 });
  return Response.json(await discover(topics));
}
