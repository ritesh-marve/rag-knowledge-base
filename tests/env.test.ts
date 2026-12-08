import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

describe('parseEnv', () => {
    it('applies defaults for optional variables', () => {
        const parsed = parseEnv({
            DATABASE_URL:
                'postgresql://postgres:postgres@localhost:5432/rag_kb',
            REDIS_URL: 'redis://localhost:6379',
            CLERK_SECRET_KEY: 'rag_test',
            SUPABASE_URL: 'https://example.supabase.co',
            SUPABASE_SECRET_KEY: 'sb_secret_test',
            OPENAI_API_KEY: 'sk-placeholder',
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