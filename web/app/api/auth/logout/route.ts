import { type NextRequest, NextResponse } from "next/server";
import { forwardedForHeader } from "@/lib/clientIp";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";

export async function POST(request: NextRequest): Promise<NextResponse> {
  // Revoke the session on the API first (it invalidates every token issued so far); only
  // deleting the cookies would leave a copied refresh token valid for 30 days. The cookies are
  // cleared even if the API call fails, so the user is always logged out on this browser.
  const access = request.cookies.get("access_token")?.value;
  const refresh = request.cookies.get("refresh_token")?.value;
  const cookie = [
    access ? `access_token=${access}` : "",
    refresh ? `refresh_token=${refresh}` : "",
  ]
    .filter(Boolean)
    .join("; ");

  if (cookie) {
    try {
      await fetch(`${apiUrl}/auth/logout`, {
        method: "POST",
        headers: { cookie, ...forwardedForHeader(request) },
      });
    } catch {
      /* API unreachable: still clear the cookies below */
    }
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set("access_token", "", { httpOnly: true, secure: true, sameSite: "none", maxAge: 0 });
  response.cookies.set("refresh_token", "", { httpOnly: true, secure: true, sameSite: "none", maxAge: 0 });
  return response;
}
