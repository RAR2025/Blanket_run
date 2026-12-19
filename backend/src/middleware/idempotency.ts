import { createHash } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { del, get, put, record } from '../database/repository.js';
import { AppError } from '../shared/errors.js';

const IDEMPOTENCY_TTL_SECONDS = 86400;

export async function idempotency(req: Request, res: Response, next: NextFunction) {
  try {
    const key = req.get('Idempotency-Key');
    if (!key) return next();
    if (key.length > 200) throw new AppError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key is too long');

    const principal = req.principal?.userId ?? req.ip ?? 'anonymous';
    const operation = `${req.method}:${req.baseUrl}${req.path}`;
    const digest = createHash('sha256').update(JSON.stringify(req.body ?? {})).digest('hex');
    const pk = `IDEMPOTENCY#${principal}#${operation}#${key}`;
    const nowEpoch = Math.floor(Date.now() / 1000);
    const ttl = nowEpoch + IDEMPOTENCY_TTL_SECONDS;

    try {
      await put(
        record('IDEMPOTENCY', pk, 'RESULT', { digest, status: 'PROCESSING', ttl }),
        'attribute_not_exists(pk) OR #ttl < :now',
        { '#ttl': 'ttl' },
        { ':now': nowEpoch }
      );
    } catch (err) {
      if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') throw err;
      const old = await get<Record<string, unknown>>(pk, 'RESULT');
      if (old) {
        if (old.digest !== digest) {
          throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'The key was previously used with a different payload');
        }
        if (old.status === 'COMPLETE' && old.statusCode && old.response !== undefined) {
          res.status(Number(old.statusCode)).json(old.response);
          return;
        }
      }
      throw new AppError(409, 'IDEMPOTENCY_IN_PROGRESS', 'An operation with this key is still processing');
    }

    let settled = false;
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      settled = true;
      const statusCode = res.statusCode;
      if (statusCode >= 500) {
        void del(pk, 'RESULT').then(() => json(body)).catch(() => json(body));
      } else {
        void put(record('IDEMPOTENCY', pk, 'RESULT', {
          digest,
          status: 'COMPLETE',
          statusCode,
          response: body,
          ttl: Math.floor(Date.now() / 1000) + IDEMPOTENCY_TTL_SECONDS
        })).then(() => json(body)).catch(() => json(body));
      }
      return res;
    };
    res.once('close', () => {
      if (!settled) {
        void del(pk, 'RESULT').catch(() => {});
      }
    });

    next();
  } catch (e) {
    next(e);
  }
}
