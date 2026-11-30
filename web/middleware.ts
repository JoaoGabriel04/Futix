import { type NextRequest, NextResponse } from "next/server";
import { NEXT_COOKIE, nextCookieAttributes, safeNextPath } from "./lib/redirect";

// Rotas de auth: bloqueadas para quem já está autenticado
const AUTH_PATHS = ["/entrar", "/cadastro"];
const PUBLIC_PATHS = ["/ui", "/auth/callback", "/api/auth", "/api/proxy"];
// Páginas públicas de correspondência exata. A landing ("/") é aberta a todos:
// não exige login nem redireciona quem já está autenticado.
const PUBLIC_EXACT_PATHS = ["/", "/manifest.webmanifest", "/robots.txt", "/sitemap.xml"];

const COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: "none" as const,
};

async function tryRefresh(
  req: NextRequest,
): Promise<{ accessToken: string; refreshToken: string } | null> {
  const refreshToken = req.cookies.get("refresh_token")?.value;
  if (!refreshToken) return null;

  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";
  try {
    const res = await fetch(`${apiUrl}/auth/refresh`, {
      method: "POST",
      headers: { Cookie: `refresh_token=${refreshToken}` },
    });
    if (!res.ok) return null;
    return res.json() as Promise<{ accessToken: string; refreshToken: string }>;
  } catch {
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Páginas de auth: redireciona para /inicio se já autenticado
  const isAuthPage = AUTH_PATHS.some((p) => pathname.startsWith(p));
  if (isAuthPage) {
    if (req.cookies.get("access_token")) {
      const url = req.nextUrl.clone();
      url.pathname = "/inicio";
      return NextResponse.redirect(url);
    }
    const tokens = await tryRefresh(req);
    if (tokens) {
      const url = req.nextUrl.clone();
      url.pathname = "/inicio";
      const response = NextResponse.redirect(url);
      response.cookies.set("access_token", tokens.accessToken, { ...COOKIE_OPTS, maxAge: 900 });
      response.cookies.set("refresh_token", tokens.refreshToken, {
        ...COOKIE_OPTS,
        maxAge: 2_592_000,
      });
      return response;
    }
    return NextResponse.next();
  }

  const isPublic =
    PUBLIC_EXACT_PATHS.includes(pathname) || PUBLIC_PATHS.some((p) => pathname.startsWith(p));
  if (isPublic) return NextResponse.next();

  if (req.cookies.get("access_token")) return NextResponse.next();

  // Sem access_token em rota protegida: tenta refresh antes de redirecionar
  const tokens = await tryRefresh(req);
  if (tokens) {
    const response = NextResponse.next();
    response.cookies.set("access_token", tokens.accessToken, { ...COOKIE_OPTS, maxAge: 900 });
    response.cookies.set("refresh_token", tokens.refreshToken, {
      ...COOKIE_OPTS,
      maxAge: 2_592_000,
    });
    return response;
  }

  // Remember where this visitor was going (a shared room, an invite) so login can take them back
  const wanted = safeNextPath(`${req.nextUrl.pathname}${req.nextUrl.search}`);
  const url = req.nextUrl.clone();
  url.pathname = "/entrar";
  url.search = "";
  const response = NextResponse.redirect(url);
  // (Next encodes the cookie value itself: encoding it here too made it double-encoded)
  if (wanted) response.cookies.set(NEXT_COOKIE, wanted, nextCookieAttributes());
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico|gif)$).*)"],
};
