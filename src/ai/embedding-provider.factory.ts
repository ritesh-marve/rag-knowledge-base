import { type Env, env } from '../config/env.js';
import { GeminiEmbeddingProvider } from './gemini-embedding.provider.js';
import { OpenAiEmbeddingProvider } from './openai-embedding.provider.js';
import type { EmbeddingProvider } from './provider.types.js';

export type EmbeddingProviderConfig = Pick<
    Env,
    | 'EMBEDDING_PROVIDER'
    | 'OPENAI_API_KEY'
    | 'OPENAI_EMBEDDING_MODEL'
    | 'OPENAI_EMBEDDING_DIMENSIONS'
    | 'GEMINI_API_KEY'
    | 'GEMINI_EMBEDDING_MODEL'
    | 'GEMINI_EMBEDDING_DIMENSIONS'
>;

export function createEmbeddingProvider(
    config: EmbeddingProviderConfig = env,
): EmbeddingProvider {
    switch (config.EMBEDDING_PROVIDER) {
        case 'openai': {
            if (!config.OPENAI_API_KEY) {
                throw new Error('OPENAI_API_KEY is required when EMBEDDING_PROVIDER=openai');
            }
            return new OpenAiEmbeddingProvider(
                config.OPENAI_API_KEY,
                config.OPENAI_EMBEDDING_MODEL,
                config.OPENAI_EMBEDDING_DIMENSIONS,
            );
        }
        case 'gemini': {
            if (!config.GEMINI_API_KEY) {
                throw new Error('GEMINI_API_KEY is required when EMBEDDING_PROVIDER=gemini');
            }
            return new GeminiEmbeddingProvider(
                config.GEMINI_API_KEY,
                config.GEMINI_EMBEDDING_MODEL,
                config.GEMINI_EMBEDDING_DIMENSIONS,
            );
        }
        default: {
            const exhaustive: never = config.EMBEDDING_PROVIDER;
            throw new Error(`Unsupported embedding provider: ${String(exhaustive)}`);
        }
    }
}
