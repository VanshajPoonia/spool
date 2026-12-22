import type { NextRequest } from "next/server";
import { firstIssues } from "@/lib/programs";
import { LANGUAGES, pickKnown } from "@/lib/topics";

export async function GET(request: NextRequest) {
  const langs = pickKnown(request.nextUrl.searchParams.get("langs"), LANGUAGES, 3);
  if (!langs.length) return Response.json({ error: "No language Spool searches for. Try ?langs=rust,go" }, { status: 400 });
  const { whole, ...list } = await firstIssues(langs);
  // The CDN shares a full answer. fetchedAt is inside it, so the page still shows when the check ran.
  return Response.json(list, whole ? { headers: { "Cache-Control": "s-maxage=900, stale-while-revalidate=2700" } } : undefined);
}
