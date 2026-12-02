import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

describe('parseEnv', () => {
    it('applies defaults for optional variables', () => {
        const parsed = parseEnv({});
        expect(parsed.NODE_ENV).toBe('development');
        expect(parsed.PORT).toBe(3000);
        expect(parsed.LOG_LEVEL).toBe('info');
    });

    it('throws on invalid PORT', () => {
        expect(() => parseEnv({ PORT: 'not-a-number' })).toThrow('Invalid environment configuration');
    });
});