import type { NextRequest } from "next/server";
import { firstIssues } from "@/lib/programs";
import { LANGUAGES, pickKnown } from "@/lib/topics";

export async function GET(request: NextRequest) {
  const langs = pickKnown(request.nextUrl.searchParams.get("langs"), LANGUAGES, 3);
  if (!langs.length) return Response.json({ error: "No language Spool searches for. Try ?langs=rust,go" }, { status: 400 });
  return Response.json(await firstIssues(langs));
}
