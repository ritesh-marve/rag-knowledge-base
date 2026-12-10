import { env } from '../config/env.js';
import { GeminiEmbeddingProvider } from './gemini-embedding.provider.js';
import type { EmbeddingProvider } from './provider.types.js';

export function createEmbeddingProvider(): EmbeddingProvider {
    if (env.EMBEDDING_PROVIDER !== 'gemini') {
        throw new Error('OpenAI embedding is disabled for now; set EMBEDDING_PROVIDER=gemini');
    }

    if (!env.GEMINI_API_KEY) {
        throw new Error('GEMINI_API_KEY is required when EMBEDDING_PROVIDER=gemini');
    }

    return new GeminiEmbeddingProvider(
        env.GEMINI_API_KEY,
        env.GEMINI_EMBEDDING_MODEL,
        env.GEMINI_EMBEDDING_DIMENSIONS,
    );
}