import { forward, safeSegments } from '@/lib/proxy';

export const dynamic = 'force-dynamic';

/** The only account endpoints a traveller needs. */
const ALLOWED = new Set(['login', 'register', 'refresh', 'logout', 'me']);

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: Request, { params }: Context): Promise<Response> {
  const path = safeSegments((await params).path);
  if (path === null || !ALLOWED.has(path)) return new Response(null, { status: 404 });
  // The refresh cookie (HttpOnly, path /auth) and the CSRF header go through; nothing else.
  return forward(request, `/auth/${path}`, {
    requestHeaders: ['content-type', 'accept', 'authorization', 'cookie', 'x-safarhub-csrf', 'user-agent', 'x-forwarded-for'],
    responseHeaders: ['content-type', 'set-cookie', 'retry-after', 'x-request-id'],
  });
}

export { handle as DELETE, handle as GET, handle as POST };
