import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import cors from 'cors';
import type { MeritDatabase } from './db/database.js';
import { createApiRouter, type ApiRouterOptions } from './routes/api.js';

const LOOPBACK_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

export function getConfiguredAllowedOrigins(extraOrigins?: string[]): Set<string> {
  const envOrigins = (process.env.MERIT_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const custom = (extraOrigins ?? []).map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
  return new Set([...envOrigins, ...custom]);
}

export function isAllowedOrigin(origin: string | undefined, extraOrigins?: string[]): boolean {
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/+$/, '');
  if (LOOPBACK_ORIGIN_RE.test(normalized)) return true;
  return getConfiguredAllowedOrigins(extraOrigins).has(normalized);
}

export interface CreateAppOptions extends ApiRouterOptions {
  allowedOrigins?: string[];
}

export function createApp(
  db: MeritDatabase,
  clientDistDir?: string,
  options?: CreateAppOptions
): Express {
  const app = express();

  app.use(
    cors({
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin, options?.allowedOrigins)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Reviewer-Token', 'X-Merit-Admin-Token'],
    })
  );

  // Reject cross-origin mutating requests from non-allowlisted origins even on simple POSTs
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin, options?.allowedOrigins)) {
      res.status(403).json({
        error: 'Origin not permitted by Merit.gg local/configured CORS policy.',
        code: 'CORS_ORIGIN_FORBIDDEN',
      });
      return;
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  app.use('/api', createApiRouter(db, options));

  if (clientDistDir && fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  return app;
}
