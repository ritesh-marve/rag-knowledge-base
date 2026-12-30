import { afterEach, describe, expect, it, vi } from 'vitest';
import type OpenAI from 'openai';
import {
    createAnswerProvider,
    type AnswerProviderConfig,
} from '../src/ai/answer-provider.factory.js';
import {
    createEmbeddingProvider,
    type EmbeddingProviderConfig,
} from '../src/ai/embedding-provider.factory.js';
import { GeminiEmbeddingProvider } from '../src/ai/gemini-embedding.provider.js';
import { OpenAiAnswerProvider } from '../src/ai/openai-answer.provider.js';
import { OpenAiEmbeddingProvider } from '../src/ai/openai-embedding.provider.js';

function makeConfig(
    overrides: Partial<EmbeddingProviderConfig> = {},
): EmbeddingProviderConfig {
    return {
        EMBEDDING_PROVIDER: 'openai',
        OPENAI_API_KEY: 'sk-test',
        OPENAI_EMBEDDING_MODEL: 'text-embedding-3-small',
        OPENAI_EMBEDDING_DIMENSIONS: 1536,
        GEMINI_API_KEY: 'gm-test',
        GEMINI_EMBEDDING_MODEL: 'gemini-embedding-001',
        GEMINI_EMBEDDING_DIMENSIONS: 1536,
        ...overrides,
    };
}

describe('createEmbeddingProvider', () => {
    it('returns OpenAiEmbeddingProvider when EMBEDDING_PROVIDER=openai', () => {
        const provider = createEmbeddingProvider(makeConfig({ EMBEDDING_PROVIDER: 'openai' }));
        expect(provider).toBeInstanceOf(OpenAiEmbeddingProvider);
    });

    it('returns GeminiEmbeddingProvider when EMBEDDING_PROVIDER=gemini', () => {
        const provider = createEmbeddingProvider(makeConfig({ EMBEDDING_PROVIDER: 'gemini' }));
        expect(provider).toBeInstanceOf(GeminiEmbeddingProvider);
    });

    it('throws when the selected provider API key is missing', () => {
        expect(() =>
            createEmbeddingProvider(
                makeConfig({ EMBEDDING_PROVIDER: 'openai', OPENAI_API_KEY: undefined }),
            ),
        ).toThrow('OPENAI_API_KEY is required');

        expect(() =>
            createEmbeddingProvider(
                makeConfig({ EMBEDDING_PROVIDER: 'gemini', GEMINI_API_KEY: undefined }),
            ),
        ).toThrow('GEMINI_API_KEY is required');
    });
});

describe('createAnswerProvider', () => {
    const baseAnswerConfig: AnswerProviderConfig = {
        EMBEDDING_PROVIDER: 'gemini',
        ANSWER_PROVIDER: 'github',
        OPENAI_API_KEY: undefined,
        OPENAI_BASE_URL: undefined,
        GITHUB_TOKEN: 'ghp_test',
        OPENAI_ANSWER_MODEL: 'gpt-4o-mini',
        GEMINI_API_KEY: 'gm-test',
        GEMINI_ANSWER_MODEL: 'gemini-3.5-flash-lite',
    };

    it('returns OpenAiAnswerProvider when ANSWER_PROVIDER=github', () => {
        const provider = createAnswerProvider(baseAnswerConfig);
        expect(provider).toBeInstanceOf(OpenAiAnswerProvider);
    });

    it('throws when ANSWER_PROVIDER=github without GITHUB_TOKEN', () => {
        expect(() =>
            createAnswerProvider({ ...baseAnswerConfig, GITHUB_TOKEN: undefined }),
        ).toThrow('GITHUB_TOKEN is required');
    });
});

describe('OpenAiEmbeddingProvider', () => {
    it('returns empty result for empty input without calling API', async () => {
        const createMock = vi.fn();
        const fakeClient = { embeddings: { create: createMock } } as unknown as OpenAI;
        const provider = new OpenAiEmbeddingProvider('sk-test', 'text-embedding-3-small', 3, fakeClient);

        const result = await provider.embedTexts([]);
        expect(result).toEqual({ vectors: [], model: 'text-embedding-3-small', totalTokens: 0 });
        expect(createMock).not.toHaveBeenCalled();
    });

    it('sorts embeddings by index, passes dimensions for v3 models, and supports embedQuery', async () => {
        const createMock = vi.fn().mockResolvedValue({
            data: [
                { index: 1, embedding: [0.4, 0.5, 0.6] },
                { index: 0, embedding: [0.1, 0.2, 0.3] },
            ],
            usage: { total_tokens: 12 },
        });
        const fakeClient = { embeddings: { create: createMock } } as unknown as OpenAI;
        const provider = new OpenAiEmbeddingProvider('sk-test', 'text-embedding-3-small', 3, fakeClient);

        const result = await provider.embedTexts(['first', 'second']);
        expect(result).toEqual({
            vectors: [
                [0.1, 0.2, 0.3],
                [0.4, 0.5, 0.6],
            ],
            model: 'text-embedding-3-small',
            totalTokens: 12,
        });
        expect(createMock).toHaveBeenCalledWith({
            model: 'text-embedding-3-small',
            input: ['first', 'second'],
            dimensions: 3,
        });

        createMock.mockResolvedValueOnce({
            data: [{ index: 0, embedding: [0.7, 0.8, 0.9] }],
            usage: { total_tokens: 5 },
        });
        const queryVec = await provider.embedQuery('hello');
        expect(queryVec).toEqual([0.7, 0.8, 0.9]);
    });

    it('throws on dimension mismatch', async () => {
        const createMock = vi.fn().mockResolvedValue({
            data: [{ index: 0, embedding: [0.1, 0.2] }],
            usage: { total_tokens: 3 },
        });
        const fakeClient = { embeddings: { create: createMock } } as unknown as OpenAI;
        const provider = new OpenAiEmbeddingProvider('sk-test', 'text-embedding-3-small', 3, fakeClient);

        await expect(provider.embedTexts(['test'])).rejects.toThrow(
            'OpenAI embedding dimension mismatch: expected 3, got 2',
        );
    });
});

describe('GeminiEmbeddingProvider', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('returns empty result for empty input without calling fetch', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const provider = new GeminiEmbeddingProvider('gm-test', 'gemini-embedding-001', 3);

        const result = await provider.embedTexts([]);
        expect(result).toEqual({ vectors: [], model: 'gemini-embedding-001', totalTokens: 0 });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('uses RETRIEVAL_DOCUMENT for embedTexts and RETRIEVAL_QUERY for embedQuery', async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        embeddings: [{ values: [0.1, 0.2, 0.3] }],
                    }),
                    { status: 200 },
                ),
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        embeddings: [{ values: [0.9, 0.8, 0.7] }],
                    }),
                    { status: 200 },
                ),
            );
        vi.stubGlobal('fetch', fetchMock);

        const provider = new GeminiEmbeddingProvider('gm-test', 'models/gemini-embedding-001', 3);

        const docRes = await provider.embedTexts(['doc text']);
        expect(docRes.vectors).toEqual([[0.1, 0.2, 0.3]]);
        const firstBody = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string);
        expect(firstBody.requests[0].taskType).toBe('RETRIEVAL_DOCUMENT');

        const queryVec = await provider.embedQuery('search query');
        expect(queryVec).toEqual([0.9, 0.8, 0.7]);
        const secondBody = JSON.parse((fetchMock.mock.calls[1]?.[1] as RequestInit).body as string);
        expect(secondBody.requests[0].taskType).toBe('RETRIEVAL_QUERY');
    });

    it('throws on dimension mismatch', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(
                new Response(
                    JSON.stringify({
                        embeddings: [{ values: [0.1, 0.2] }],
                    }),
                    { status: 200 },
                ),
            ),
        );
        const provider = new GeminiEmbeddingProvider('gm-test', 'gemini-embedding-001', 3);

        await expect(provider.embedTexts(['test'])).rejects.toThrow(
            'Gemini embedding dimension mismatch: expected 3, got 2',
        );
    });
});
