import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

export async function middleware(request: NextRequest) {
  const host = request.headers.get("host");

  if (host?.startsWith("www.") && !host.includes("localhost")) {
    const url = request.nextUrl.clone();
    url.host = host.replace(/^www\./, "");
    return NextResponse.redirect(url, 301);
  }

  const protectedPatterns = [
    /^\/friends(\/.*)?$/,                    // /friends and /friends/*
    /^\/team-settings(\/.*)?$/,              // /team-settings and /team-settings/*
    /^\/match\/enroll(\/.*)?$/,              // /match/enroll and /match/enroll/*
    /^\/tickets(\/.*)?$/,                    // /tickets and /tickets/*
    /^\/account-manage(\/.*)?$/,             // /account-manage and /account-manage/*
    /^\/chat-feature(\/.*)?$/,               // /chat-feature and /chat-feature/*
    /^\/profile\/[^\/]+$/,                   // /profile/[id]
    /^\/money-match\/[^\/]+$/,               // /money-match/[id]
  ];

  const isProtected = protectedPatterns.some((pattern) =>
    pattern.test(request.nextUrl.pathname),
  );

  if (!isProtected) {
    return NextResponse.next();
  }

  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
    secureCookie: process.env.NODE_ENV === "production",
  });

  if (!token) {
    const signInUrl = new URL("/sign-in", request.url);
    signInUrl.searchParams.set(
      "callbackUrl",
      request.nextUrl.pathname + request.nextUrl.search,
    );

    return NextResponse.redirect(signInUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt (metadata files)
     */
    "/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|images|svg).*)",
  ],
};

/*
    Middleware
    
    It's common to use Middleware for authentication or other purposes that involve rewriting the user to a different page. In order for the <Link /> 
    component to properly prefetch links with rewrites via Middleware, you need to tell Next.js both the URL to display and the URL to prefetch. 
    This is required to avoid un-necessary fetches to middleware to know the correct route to prefetch.

    For example, if you want to serve a /dashboard route that has authenticated and visitor views, you may add something similar to the following 
    in your Middleware to redirect the user to the correct page:

    https://nextjs.org/docs/pages/api-reference/components/link

*/

// export function middleware(req) {
//     const nextUrl = req.nextUrl
//     if (nextUrl.pathname === '/dashboard') {
//       if (req.cookies.authToken) {
//         return NextResponse.rewrite(new URL('/auth/dashboard', req.url))
//       } else {
//         return NextResponse.rewrite(new URL('/public/dashboard', req.url))
//       }
//     }
// }

/*
    Good to know: If you're using Dynamic Routes, you'll need to adapt your as and href props. For example, if you have a Dynamic Route like /dashboard/[user] 
    that you want to present differently via middleware, you would write: <Link href={{ pathname: '/dashboard/authed/[user]', query: { user: username } }} as="/dashboard/[user]">Profile</Link>

*/
