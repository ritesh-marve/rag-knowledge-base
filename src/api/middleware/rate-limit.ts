import type { NextFunction, Request, Response } from 'express';
import { queueRedis } from '../../queue/redis.js';
import { getAuthContext } from './auth.js';

export interface RateLimitStore {
    increment(key: string, windowSeconds: number): Promise<number>;
}

export interface RateLimitOptions {
    maxRequests?: number;
    windowSeconds?: number;
    keyPrefix?: string;
    store?: RateLimitStore;
}

const defaultStore: RateLimitStore = {
    async increment(key: string, windowSeconds: number): Promise<number> {
        const count = await queueRedis.incr(key);
        if (count === 1) {
            await queueRedis.expire(key, windowSeconds);
        }
        return count;
    },
};

export function createAnswerRateLimiter(options: RateLimitOptions = {}) {
    const maxRequests = options.maxRequests ?? 20;
    const windowSeconds = options.windowSeconds ?? 60;
    const keyPrefix = options.keyPrefix ?? 'ratelimit:answers';
    const store = options.store ?? defaultStore;

    return async function answerRateLimitMiddleware(
        req: Request,
        res: Response,
        next: NextFunction,
    ) {
        try {
            const { workspaceId, clerkUserId } = getAuthContext(req);
            const key = `${keyPrefix}:${workspaceId}:${clerkUserId}`;
            const count = await store.increment(key, windowSeconds);

            if (count > maxRequests) {
                res.setHeader('Retry-After', String(windowSeconds));
                res.status(429).json({
                    error: {
                        code: 'RATE_LIMITED',
                        message: 'Too many answer requests. Please try again later.',
                        requestId: req.id,
                    },
                });
                return;
            }

            next();
        } catch (err) {
            next(err);
        }
    };
}
