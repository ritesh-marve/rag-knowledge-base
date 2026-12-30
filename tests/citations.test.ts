import { describe, expect, it } from 'vitest';
import {
    isModelRefusal,
    selectCitedChunks,
} from '../src/module/retrieval/citations.js';

describe('selectCitedChunks', () => {
    const chunks = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }];

    it('extracts single-bracket citations', () => {
        expect(selectCitedChunks('Policy is 20 days [S1] and 5 days [S3].', chunks)).toEqual([
            { id: 'c1' },
            { id: 'c3' },
        ]);
    });

    it('extracts grouped comma and semicolon citations', () => {
        expect(selectCitedChunks('Laptops must auto-lock [S1, S2].', chunks)).toEqual([
            { id: 'c1' },
            { id: 'c2' },
        ]);
        expect(selectCitedChunks('Approved within 5-7 days [S1; S3].', chunks)).toEqual([
            { id: 'c1' },
            { id: 'c3' },
        ]);
    });

    it('ignores out-of-range indices and returns empty when none match', () => {
        expect(selectCitedChunks('See [S99] for details.', chunks)).toEqual([]);
        expect(selectCitedChunks('No citations here.', chunks)).toEqual([]);
    });
});

describe('isModelRefusal', () => {
    it('detects refusal phrases case-insensitively', () => {
        expect(isModelRefusal('There is insufficient evidence in the workspace documents.')).toBe(true);
        expect(isModelRefusal('The provided documents do not specify a bank account.')).toBe(true);
        expect(isModelRefusal('The documents do not mention an annual budget.')).toBe(true);
        expect(isModelRefusal('Approved refunds are issued within 5-7 business days [S1].')).toBe(false);
    });
});
