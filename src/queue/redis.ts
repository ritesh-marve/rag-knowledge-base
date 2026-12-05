import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../shared/logger.js';

export const queueRedis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
});

queueRedis.on('connect', () => {
    logger.info('Redis queue connection established');
});

queueRedis.on('error', (err) => {
    logger.error({ err }, 'Redis queue connection error');
});