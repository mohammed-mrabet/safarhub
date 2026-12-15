import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export interface RequestWithId extends Request {
  id: string;
}

const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Gives every request an id, propagated to downstream services and returned to
 * the client, so one user action can be followed across all service logs.
 * Client-supplied ids are accepted only if they look safe (no log injection).
 */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.headers['x-request-id'];
    const id = typeof incoming === 'string' && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID();
    (req as RequestWithId).id = id;
    res.setHeader('x-request-id', id);
    next();
  }
}
