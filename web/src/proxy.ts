import { type NextRequest, NextResponse } from "next/server";

import { ACTION_PAGES, findRoute, isGranted, LOAD_ACTION_PAGE, POST_HANDLERS, type Route } from "@/config/access";
import { pageHasAction } from "@/server/auth/action-manifest";
import { userFromToken } from "@/server/auth/current-user";
import { sessionCookieOptions } from "@/server/auth/session-cookie";
import { refreshSessionToken, SESSION_COOKIE } from "@/server/auth/session-token";
import { contentSecurityPolicy } from "@/server/security-headers";

/** No page lives here, so rewriting to it renders the application's 404. */
const NOT_FOUND_PATH = "/_missing";

const isRead = (method: string) => method === "GET" || method === "HEAD";

/** Lists the dynamic routes of the app; only the Pages Router would ever ask for it. */
const ROUTE_MANIFEST = /^\/_next\/static\/[^/]+\/_ssgManifest\.js$/;

/** The router answers a malformed escape with a bare 500 before any of our code runs. */
function isMalformed(pathname: string): boolean {
  try {
    decodeURIComponent(pathname);
    return false;
  } catch {
    return true;
  }
}

/**
 * The same answer for a URL that does not exist and one the user may not open, so
 * nothing tells them apart (decision 028).
 */
function notFound(request: NextRequest) {
  if (!isRead(request.method)) return new NextResponse("Not found", { status: 404 });
  const url = request.nextUrl.clone();
  url.pathname = NOT_FOUND_PATH;
  url.search = "";
  return NextResponse.rewrite(url);
}

function redirectToLogin(request: NextRequest) {
  // Behind CloudFront the request host is the Function URL; redirect to the public URL.
  const login = new URL("/api/auth/login", process.env.APP_URL ?? request.url);
  login.searchParams.set("returnTo", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

/** Decided before anything streams: with `cacheComponents` the status is sent before a page guard runs. */
async function authorize(request: NextRequest): Promise<NextResponse> {
  // A trailing slash is checked like the page itself: Next no longer redirects it before the proxy.
  const pathname = request.nextUrl.pathname.replace(/(.)\/+$/, "$1");
  const route = findRoute(pathname);
  if (route?.access === "public") return NextResponse.next();
  // Hot reload and the dev overlay.
  if (process.env.NODE_ENV === "development" && /^\/(_next|__nextjs)/.test(pathname)) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  let user;
  try {
    user = token ? await userFromToken(token) : null;
  } catch (error) {
    console.error("Could not check the session", error);
    return new NextResponse("Servicio no disponible. Vuelve a intentarlo.", { status: 503 });
  }
  // Without a valid session every URL, existing or not, goes to sign in.
  if (!user) return redirectToLogin(request);

  const response = decide(request, route, pathname, user.permissions);
  // Any request from a valid session counts as activity (decision 036).
  const renewed = await refreshSessionToken(token!, process.env.AUTH_SESSION_SECRET ?? "");
  if (renewed) response.cookies.set(SESSION_COOKIE, renewed.token, sessionCookieOptions(renewed.maxAge));
  return response;
}

function decide(request: NextRequest, route: Route | null, pathname: string, permissions: string[]): NextResponse {
  const { searchParams } = request.nextUrl;
  if (!route || isMalformed(pathname) || !isGranted(route, permissions, searchParams)) return notFound(request);

  if (!isRead(request.method)) {
    if (request.method === "POST" && POST_HANDLERS.has(route.pattern)) return NextResponse.next();
    // Every other write is a Server Action, posted by its own page.
    const action = request.headers.get("next-action");
    if (route.pattern === LOAD_ACTION_PAGE.page && !permissions.includes(LOAD_ACTION_PAGE.permission)) {
      return notFound(request);
    }
    const accepted = request.method === "POST" && ACTION_PAGES.has(route.pattern) && action !== null && pageHasAction(route.pattern, action);
    if (!accepted) return notFound(request);
  }
  return NextResponse.next();
}

/**
 * 1. In AWS only CloudFront may reach the Lambda Function URL: CloudFront adds a
 *    secret header that direct callers of the (public) Function URL cannot know.
 * 2. Session and permission of the URL, so a denied page is a plain 404.
 *    Every read, action and route handler checks them again on the server.
 */
export async function proxy(request: NextRequest) {
  const originSecret = process.env.ORIGIN_VERIFY_SECRET;
  const isHealth = request.nextUrl.pathname === "/api/health"; // Lambda Web Adapter readiness probe (local call)
  if (originSecret && !isHealth && request.headers.get("x-origin-verify") !== originSecret) {
    return new NextResponse("Forbidden", { status: 403 });
  }
  const response = ROUTE_MANIFEST.test(request.nextUrl.pathname)
    ? new NextResponse("Not found", { status: 404 })
    : await authorize(request);
  response.headers.set(
    "Content-Security-Policy",
    contentSecurityPolicy(process.env.AUTH_DOMAIN, process.env.NODE_ENV === "development"),
  );
  return response;
}

export const config = {
  // Only build assets (public, served by CloudFront from its cache) skip the proxy.
  matcher: ["/((?!_next/static/|favicon\\.ico$).*)", "/_next/static/:buildId/_ssgManifest.js"],
};
