import { forward, safeSegments } from '@/lib/proxy';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: Request, { params }: Context): Promise<Response> {
  const path = safeSegments((await params).path);
  if (path === null || path.startsWith('internal')) return new Response(null, { status: 404 });
  return forward(request, `/api/${path}`, {
    requestHeaders: ['content-type', 'accept', 'accept-language', 'authorization', 'idempotency-key', 'stripe-signature', 'user-agent', 'x-forwarded-for'],
    responseHeaders: ['content-type', 'content-disposition', 'retry-after', 'x-request-id', 'cache-control', 'x-total-count'],
  });
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
