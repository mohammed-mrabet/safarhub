import { NextResponse, type NextRequest } from 'next/server';

const LOCALES = ['fr', 'en', 'ar'];

function preferredLocale(request: NextRequest): string {
  const header = request.headers.get('accept-language') ?? '';
  for (const part of header.split(',')) {
    const code = part.split(';')[0].trim().slice(0, 2).toLowerCase();
    if (LOCALES.includes(code)) return code;
  }
  return 'fr';
}

/**
 * 1. Pages live under /fr, /en or /ar: other paths are redirected to the visitor's language.
 * 2. Strict Content-Security-Policy with a per-request nonce: only scripts that
 *    Next.js itself emits (carrying the nonce) can run.
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const first = pathname.split('/')[1] ?? '';
  if (!LOCALES.includes(first)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${preferredLocale(request)}${pathname === '/' ? '' : pathname}`;
    url.search = search;
    return NextResponse.redirect(url);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV !== 'production';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://js.stripe.com${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    // Stripe Elements (test mode): its script, its iframes and its API. Scripts it loads
    // are allowed through 'strict-dynamic'; the host is listed for older browsers.
    "img-src 'self' data: https://*.stripe.com",
    "font-src 'self'",
    "connect-src 'self' https://api.stripe.com",
    "frame-src https://js.stripe.com https://hooks.stripe.com",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join('; ');

  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  // Pages only: not the API and auth proxies, static files or images.
  matcher: [{ source: '/((?!api|auth|_next/static|_next/image|favicon.ico|icon.svg).*)' }],
};
