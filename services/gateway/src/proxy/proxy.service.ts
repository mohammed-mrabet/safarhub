import { Inject, Injectable, Logger, PayloadTooLargeException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GATEWAY_CONFIG, GatewayConfig } from '../config';

/**
 * Hop-by-hop headers (RFC 9110 §7.6.1) and headers the gateway owns.
 * `accept-encoding` is negotiated by the gateway itself: Node's fetch decodes the
 * response but does not decode every encoding a browser accepts (Chrome sends zstd,
 * FrankenPHP compresses with it), and the decoded body is what the client receives.
 */
const STRIPPED_REQUEST_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer',
  'transfer-encoding', 'upgrade', 'host', 'cookie', 'x-forwarded-for', 'x-forwarded-host',
  'x-forwarded-proto', 'x-real-ip', 'x-request-id', 'content-length', 'accept-encoding',
]);
const FORWARDED_RESPONSE_HEADERS = new Set([
  'content-type', 'content-disposition', 'cache-control', 'etag', 'last-modified', 'location',
  'x-total-count', 'retry-after',
]);

export const UPSTREAM_TIMEOUT_MS = 15_000;

/**
 * Streams requests to the internal services. Bodies are never buffered whole
 * and are cut off past MAX_BODY_BYTES.
 */
@Injectable()
export class ProxyService {
  private readonly logger = new Logger(ProxyService.name);

  constructor(@Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig) {}

  async forward(req: Request, res: Response, requestId: string, upstreamBaseUrl: string): Promise<void> {
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > this.config.maxBodyBytes) throw new PayloadTooLargeException('Request body too large');

    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      const lower = name.toLowerCase();
      if (STRIPPED_REQUEST_HEADERS.has(lower) || lower.startsWith('x-internal-') || value === undefined) continue;
      headers.set(lower, Array.isArray(value) ? value.join(', ') : value);
    }
    headers.set('x-request-id', requestId);
    headers.set('x-forwarded-for', req.ip ?? '');
    headers.set('x-forwarded-proto', req.protocol);

    const hasBody = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const target = `${upstreamBaseUrl}${req.originalUrl}`;

    let upstream: globalThis.Response;
    try {
      upstream = await fetch(target, {
        method: req.method,
        headers,
        body: hasBody ? (Readable.toWeb(req.pipe(this.sizeLimiter())) as ReadableStream) : undefined,
        // Required by Node's fetch when streaming a request body.
        ...(hasBody ? { duplex: 'half' } : {}),
        redirect: 'manual',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      } as RequestInit);
    } catch (err) {
      const name = (err as Error).name;
      if (name === 'PayloadTooLargeError') throw new PayloadTooLargeException('Request body too large');
      const status = name === 'TimeoutError' ? 504 : 502;
      this.logger.error(`Upstream ${req.method} ${req.originalUrl} failed: ${name} (${requestId})`);
      res.status(status).json({ statusCode: status, message: 'Upstream service unavailable', requestId });
      return;
    }

    res.status(upstream.status);
    upstream.headers.forEach((value, name) => {
      if (FORWARDED_RESPONSE_HEADERS.has(name)) res.setHeader(name, value);
    });
    if (!upstream.body) {
      res.end();
      return;
    }
    await pipeline(Readable.fromWeb(upstream.body as never), res);
  }

  private sizeLimiter(): Transform {
    const max = this.config.maxBodyBytes;
    let seen = 0;
    return new Transform({
      transform(chunk: Buffer, _enc, cb) {
        seen += chunk.length;
        if (seen > max) {
          const err = new Error('Request body too large');
          err.name = 'PayloadTooLargeError';
          cb(err);
          return;
        }
        cb(null, chunk);
      },
    });
  }
}
