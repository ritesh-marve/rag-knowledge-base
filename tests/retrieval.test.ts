import { describe, expect, it, vi } from 'vitest';
import {
    fuseHybridResults,
    retrieveRelevantChunks,
} from '../src/module/retrieval/retrieval.service.js';

describe('fuseHybridResults', () => {
    it('boosts chunks appearing in both vector and FTS results', () => {
        const result = fuseHybridResults(
            [
                {
                    chunkId: 'c1',
                    documentId: 'd1',
                    documentName: 'handbook.md',
                    chunkIndex: 0,
                    content: 'Annual leave policy is 20 days.',
                    pageNumber: null,
                    sectionTitle: 'Leave',
                    vectorScore: 0.82,
                },
                {
                    chunkId: 'c2',
                    documentId: 'd1',
                    documentName: 'handbook.md',
                    chunkIndex: 1,
                    content: 'Sick leave policy is 10 days.',
                    pageNumber: null,
                    sectionTitle: 'Leave',
                    vectorScore: 0.79,
                },
            ],
            [
                {
                    chunkId: 'c2',
                    documentId: 'd1',
                    documentName: 'handbook.md',
                    chunkIndex: 1,
                    content: 'Sick leave policy is 10 days.',
                    pageNumber: null,
                    sectionTitle: 'Leave',
                    ftsScore: 0.9,
                },
            ],
        );

        expect(result.hasSufficientEvidence).toBe(true);
        expect(result.chunks).toHaveLength(2);
        expect(result.chunks[0]?.chunkId).toBe('c2');
        expect(result.chunks[0]?.ftsScore).toBe(0.9);
        expect(result.chunks[0]?.vectorScore).toBe(0.79);
    });

    it('returns insufficient evidence when vector score is below threshold and FTS is empty', () => {
        const result = fuseHybridResults(
            [
                {
                    chunkId: 'c1',
                    documentId: 'd1',
                    documentName: 'handbook.md',
                    chunkIndex: 0,
                    content: 'Unrelated text.',
                    pageNumber: 1,
                    sectionTitle: null,
                    vectorScore: 0.12,
                },
            ],
            [],
            { minVectorSimilarity: 0.25 },
        );

        expect(result.hasSufficientEvidence).toBe(false);
        expect(result.chunks).toEqual([]);
    });

    it('allows FTS-matched chunks even when vector similarity is low', () => {
        const result = fuseHybridResults(
            [],
            [
                {
                    chunkId: 'c3',
                    documentId: 'd2',
                    documentName: 'codes.pdf',
                    chunkIndex: 0,
                    content: 'Error code ERR_QUOTA_99 means workspace limit.',
                    pageNumber: 4,
                    sectionTitle: null,
                    ftsScore: 0.45,
                },
            ],
            { minVectorSimilarity: 0.25 },
        );

        expect(result.hasSufficientEvidence).toBe(true);
        expect(result.chunks).toHaveLength(1);
        expect(result.chunks[0]?.chunkId).toBe('c3');
    });
});

describe('retrieveRelevantChunks', () => {
    it('returns empty insufficient result for blank questions without calling providers', async () => {
        const embedQuery = vi.fn();
        const searchVector = vi.fn();
        const searchFts = vi.fn();

        const result = await retrieveRelevantChunks(
            '11111111-1111-4111-8111-111111111111',
            '   ',
            {},
            { embedQuery, searchVector, searchFts },
        );

        expect(result.hasSufficientEvidence).toBe(false);
        expect(result.chunks).toEqual([]);
        expect(embedQuery).not.toHaveBeenCalled();
    });

    it('passes workspaceId to both vector and FTS searches', async () => {
        const workspaceId = '11111111-1111-4111-8111-111111111111';
        const embedQuery = vi.fn().mockResolvedValue([0.1, 0.2, 0.3]);
        const searchVector = vi.fn().mockResolvedValue([
            {
                chunkId: 'c1',
                documentId: 'd1',
                documentName: 'guide.md',
                chunkIndex: 0,
                content: 'Deployment uses Docker.',
                pageNumber: null,
                sectionTitle: 'Deployment',
                vectorScore: 0.88,
            },
        ]);
        const searchFts = vi.fn().mockResolvedValue([]);

        const result = await retrieveRelevantChunks(
            workspaceId,
            'How does deployment work?',
            { topK: 4, candidateLimit: 10 },
            { embedQuery, searchVector, searchFts },
        );

        expect(embedQuery).toHaveBeenCalledWith('How does deployment work?');
        expect(searchVector).toHaveBeenCalledWith(workspaceId, [0.1, 0.2, 0.3], 10);
        expect(searchFts).toHaveBeenCalledWith(workspaceId, 'How does deployment work?', 10);
        expect(result.hasSufficientEvidence).toBe(true);
        expect(result.chunks).toHaveLength(1);
    });
});
