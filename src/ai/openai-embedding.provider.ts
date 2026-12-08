import OpenAI from 'openai';
import { env } from '../config/env.js';
import type { EmbeddingProvider, EmbeddingResult } from './provider.types.js';

const EMBEDDING_BATCH_SIZE = 64;

export class OpenAiEmbeddingProvider implements EmbeddingProvider {
    private readonly client: OpenAI;
    private readonly model: string;

    constructor(apiKey = env.OPENAI_API_KEY, model = env.OPENAI_EMBEDDING_MODEL) {
        this.client = new OpenAI({
            apiKey,
            timeout: 30_000,
            maxRetries: 2,
        });
        this.model = model;
    }

    async embedTexts(texts: string[]): Promise<EmbeddingResult> {
        if (texts.length === 0) {
            return { vectors: [], model: this.model, totalTokens: 0 };
        }

        const vectors: number[][] = [];
        let totalTokens = 0;

        for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
            const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE);

            const response = await this.client.embeddings.create({
                model: this.model,
                input: batch,
            });

            const sorted = [...response.data].sort((a, b) => a.index - b.index);
            for (const item of sorted) {
                vectors.push(item.embedding);
            }

            totalTokens += response.usage?.total_tokens ?? 0;
        }

        return {
            vectors,
            model: this.model,
            totalTokens,
        };
    }
}