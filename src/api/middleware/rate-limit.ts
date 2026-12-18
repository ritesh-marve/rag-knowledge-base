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
    message?: string;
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

export function createRateLimiter(
    defaults: Required<Pick<RateLimitOptions, 'maxRequests' | 'windowSeconds' | 'keyPrefix' | 'message'>>,
    options: RateLimitOptions = {},
) {
    const maxRequests = options.maxRequests ?? defaults.maxRequests;
    const windowSeconds = options.windowSeconds ?? defaults.windowSeconds;
    const keyPrefix = options.keyPrefix ?? defaults.keyPrefix;
    const message = options.message ?? defaults.message;
    const store = options.store ?? defaultStore;

    return async function rateLimitMiddleware(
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
                        message,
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

export function createAnswerRateLimiter(options: RateLimitOptions = {}) {
    return createRateLimiter(
        {
            maxRequests: 20,
            windowSeconds: 60,
            keyPrefix: 'ratelimit:answers',
            message: 'Too many answer requests. Please try again later.',
        },
        options,
    );
}

export function createUploadRateLimiter(options: RateLimitOptions = {}) {
    return createRateLimiter(
        {
            maxRequests: 30,
            windowSeconds: 60,
            keyPrefix: 'ratelimit:uploads',
            message: 'Too many document upload requests. Please try again later.',
        },
        options,
    );
}
