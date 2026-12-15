import { Inject, Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { liveConnections } from './metrics';
import { LiveNotification, LivePublisher } from './processor';
import { TOKEN_VERIFIER, TokenVerifier } from './token-verifier';

const ORG = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Pushes notifications to partners (their organisation's room), administrators,
 * and travellers waiting on their checkout page (their own room).
 *
 * Security model: the client sends its access token in the handshake; rooms are
 * assigned by the server from the verified claims (a client cannot choose to
 * join another user's room), and the socket is closed when the token expires.
 */
@WebSocketGateway({
  path: '/ws',
  cors: { origin: (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:3001').split(','), credentials: true },
  // Notifications are small: refuse large frames.
  maxHttpBufferSize: 16 * 1024,
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect, LivePublisher {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly expiryTimers = new Map<string, NodeJS.Timeout>();

  @WebSocketServer()
  server: Server;

  constructor(@Inject(TOKEN_VERIFIER) private readonly verifier: TokenVerifier) {}

  async handleConnection(client: Socket): Promise<void> {
    const token = client.handshake.auth?.token;
    if (typeof token !== 'string' || token.length > 4096) {
      client.emit('error', { message: 'Authentication required' });
      client.disconnect(true);
      return;
    }
    try {
      const claims = await this.verifier.verify(token);
      const rooms = [`user:${claims.sub}`];
      if (claims.roles.includes('ADMIN')) rooms.push('role:ADMIN');
      if (claims.roles.includes('PARTNER') && typeof claims.org === 'string' && ORG.test(claims.org)) rooms.push(`org:${claims.org}`);
      await client.join(rooms);
      const msLeft = claims.exp * 1000 - Date.now();
      this.expiryTimers.set(
        client.id,
        setTimeout(() => {
          client.emit('session_expired');
          client.disconnect(true);
        }, Math.max(0, msLeft)),
      );
      liveConnections.inc();
      client.data.counted = true;
      client.emit('ready', { rooms });
    } catch {
      client.emit('error', { message: 'Invalid or expired token' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    if (client.data.counted) liveConnections.dec();
    const timer = this.expiryTimers.get(client.id);
    if (timer) clearTimeout(timer);
    this.expiryTimers.delete(client.id);
  }

  publish(rooms: string[], notification: LiveNotification): void {
    if (!this.server) {
      this.logger.warn('WebSocket server not ready, notification dropped');
      return;
    }
    // A user in several target rooms receives the notification once.
    this.server.to(rooms).emit('notification', notification);
  }
}
