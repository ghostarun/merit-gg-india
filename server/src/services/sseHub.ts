import type { Response } from 'express';

export interface SseClient {
  id: string;
  res: Response;
}

export class SseHub {
  private clients: Map<string, SseClient> = new Map();

  addClient(id: string, res: Response): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ id, ts: new Date().toISOString() })}\n\n`);
    this.clients.set(id, { id, res });
  }

  removeClient(id: string): void {
    this.clients.delete(id);
  }

  broadcast(event: string, payload: unknown): void {
    const chunk = `event: ${event}\ndata: ${JSON.stringify({ payload, ts: new Date().toISOString() })}\n\n`;
    for (const [id, client] of this.clients.entries()) {
      try {
        client.res.write(chunk);
      } catch {
        this.clients.delete(id);
      }
    }
  }

  heartbeat(): void {
    const chunk = `: heartbeat ${Date.now()}\n\n`;
    for (const [id, client] of this.clients.entries()) {
      try {
        client.res.write(chunk);
      } catch {
        this.clients.delete(id);
      }
    }
  }

  get clientCount(): number {
    return this.clients.size;
  }
}

export const sseHub = new SseHub();
