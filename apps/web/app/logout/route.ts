import { sessionCookie } from "@content-engineer/core";

export const dynamic = "force-dynamic";

export async function GET() {
  return new Response(null, { status: 303, headers: { location: "/login", "set-cookie": sessionCookie(null) } });
}
