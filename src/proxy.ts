import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { assignVariant, isVariant, VARIANT_COOKIE, VISITOR_COOKIE } from "@/lib/experiment";
import { isRealVisit, isVisitorId } from "@/lib/experiment-types";

const THIRTY_DAYS = 60 * 60 * 24 * 30;

/* The landing page runs one A/B test. A random ID in a cookie picks the version, and a visitor keeps it. */
export async function proxy(request: NextRequest) {
  const known = request.cookies.get(VARIANT_COOKIE)?.value;
  if (isVariant(known)) return NextResponse.rewrite(new URL(`/v/${known}`, request.url));
  if (!isRealVisit(request.method, request.headers)) return NextResponse.next();

  const sent = request.cookies.get(VISITOR_COOKIE)?.value;
  const id = isVisitorId(sent) ? sent : crypto.randomUUID();
  const variant = await assignVariant(id);
  if (!variant) return NextResponse.next();

  const res = NextResponse.rewrite(new URL(`/v/${variant}`, request.url));
  const opts = { maxAge: THIRTY_DAYS, path: "/", sameSite: "lax", secure: true } as const;
  res.cookies.set(VISITOR_COOKIE, id, { ...opts, httpOnly: true });
  res.cookies.set(VARIANT_COOKIE, variant, { ...opts, httpOnly: true });
  return res;
}

export const config = { matcher: "/" };
