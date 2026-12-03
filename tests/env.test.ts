import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

describe('parseEnv', () => {
    it('applies defaults for optional variables', () => {
        const parsed = parseEnv({
            DATABASE_URL:
                'postgresql: //postgres:postgres@localhost:5432/rag_kb',
            CLERK_SECRET_KEY: 'rag_test',
        });
        expect(parsed.NODE_ENV).toBe('development');
        expect(parsed.PORT).toBe(3000);
        expect(parsed.LOG_LEVEL).toBe('info');
        expect(parsed.CLERK_SECRET_KEY).toBe('rag_test');
    });

    it('throws on invalid PORT', () => {
        expect(() => parseEnv({ PORT: 'not-a-number' })).toThrow('Invalid environment configuration');
    });
});