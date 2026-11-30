import { type NextRequest, NextResponse } from "next/server";
import { NEXT_COOKIE, safeNextPath } from "../../../lib/redirect";

const COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: "none" as const,
};

export async function GET(request: NextRequest): Promise<NextResponse> {
  const t = request.nextUrl.searchParams.get("t");
  if (!t) return NextResponse.redirect(new URL("/entrar", request.url));

  try {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";
    const res = await fetch(`${apiUrl}/auth/exchange?t=${encodeURIComponent(t)}`);
    if (!res.ok) return NextResponse.redirect(new URL("/entrar", request.url));

    const { accessToken, refreshToken, isNew } = (await res.json()) as {
      accessToken: string;
      refreshToken: string;
      isNew: boolean;
    };

    // a returning user goes back to the link they opened before logging in (the cookie stays for
    // new accounts, who finish their profile first and are then sent there)
    const wanted = safeNextPath(request.cookies.get(NEXT_COOKIE)?.value);
    const destination = isNew ? "/cadastro/perfil" : (wanted ?? "/inicio");
    const response = NextResponse.redirect(new URL(destination, request.url));
    if (!isNew && wanted) response.cookies.set(NEXT_COOKIE, "", { path: "/", maxAge: 0 });
    response.cookies.set("access_token", accessToken, { ...COOKIE_OPTS, maxAge: 900 });
    response.cookies.set("refresh_token", refreshToken, { ...COOKIE_OPTS, maxAge: 2_592_000 });
    return response;
  } catch {
    return NextResponse.redirect(new URL("/entrar", request.url));
  }
}
