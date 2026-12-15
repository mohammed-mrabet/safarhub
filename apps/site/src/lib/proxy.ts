/**
 * Same-origin proxy to the gateway. The browser only ever talks to this site
 * (strict CSP: connect-src 'self'); the gateway address is read at runtime.
 */
export async function forward(request: Request, path: string, opts: { requestHeaders: string[]; responseHeaders: string[] }): Promise<Response> {
  const gateway = process.env.GATEWAY_INTERNAL_URL ?? 'http://localhost:3000';
  const url = new URL(request.url);
  const target = new URL(path, gateway);
  target.search = url.search;

  const headers = new Headers();
  for (const name of opts.requestHeaders) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const hasBody = !['GET', 'HEAD'].includes(request.method);
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      duplex: 'half',
      redirect: 'manual',
      cache: 'no-store',
    } as RequestInit & { duplex: 'half' });
  } catch {
    return Response.json({ title: 'Service unavailable', status: 502 }, { status: 502, headers: { 'content-type': 'application/problem+json' } });
  }
  const out = new Headers();
  for (const name of opts.responseHeaders) {
    if (name === 'set-cookie') {
      for (const cookie of upstream.headers.getSetCookie()) out.append('set-cookie', cookie);
    } else {
      const value = upstream.headers.get(name);
      if (value) out.set(name, value);
    }
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

/** Rejects "." and ".." segments so a path can never climb out of its prefix. */
export function safeSegments(segments: string[]): string | null {
  if (segments.some((s) => s === '.' || s === '..' || s === '')) return null;
  return segments.map(encodeURIComponent).join('/');
}
