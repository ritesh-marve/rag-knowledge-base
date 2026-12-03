import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/api/app.js';

describe('Health endpoints', () => {
    const app = createApp({ checkDatabaseHealth: async () => true });

    it('GET /health returns 200 ok', async () => {
        const res = await request(app).get('/health');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: 'ok', service: 'api' });
        expect(res.headers['x-request-id']).toBeTruthy();
    });

    it('GET /health/live returns 200 ok', async () => {
        const res = await request(app).get('/health/live');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: 'ok', service: 'api' });
    });

    it('GET /health/ready returns 200 ok', async () => {
        const res = await request(app).get('/health/ready');

        expect(res.status).toBe(200);
        expect(res.body.status).toBe('ok');
    });

    it('preserves incoming x-request-id header', async () => {
        const res = await request(app)
            .get('/health')
            .set('x-request-id', 'test-correlation-123');

        expect(res.headers['x-request-id']).toBe('test-correlation-123');
    });

    it('returns standard error envelope for unknown routes', async () => {
        const res = await request(app).get('/does-not-exist');

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
            error: {
                code: 'NOT_FOUND',
                message: 'Route not found',
                requestId: expect.any(String),
            },
        });
    });
});