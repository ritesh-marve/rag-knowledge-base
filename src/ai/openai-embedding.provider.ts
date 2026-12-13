import OpenAI from 'openai';
import type {
    EmbeddingProvider,
    EmbeddingResult,
    EmbedTextsOptions,
} from './provider.types.js';

const EMBEDDING_BATCH_SIZE = 64;
const DEFAULT_DIMENSIONS = 1536;

export class OpenAiEmbeddingProvider implements EmbeddingProvider {
    private readonly client: OpenAI;
    private readonly model: string;
    private readonly dimensions: number;

    constructor(
        apiKey: string,
        model = 'text-embedding-3-small',
        dimensions = DEFAULT_DIMENSIONS,
        client?: OpenAI,
    ) {
        if (!apiKey) {
            throw new Error('OPENAI_API_KEY is required');
        }
        if (!Number.isInteger(dimensions) || dimensions <= 0) {
            throw new Error(`Invalid embedding dimensions: ${dimensions}`);
        }

        this.client =
            client ??
            new OpenAI({
                apiKey,
                timeout: 30_000,
                maxRetries: 2,
            });
        this.model = model;
        this.dimensions = dimensions;
    }

    async embedTexts(texts: string[], _options?: EmbedTextsOptions): Promise<EmbeddingResult> {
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
                ...(this.model.startsWith('text-embedding-3-')
                    ? { dimensions: this.dimensions }
                    : {}),
            });

            if (response.data.length !== batch.length) {
                throw new Error('OpenAI embedding count mismatch');
            }

            const sorted = [...response.data].sort((a, b) => a.index - b.index);
            for (const item of sorted) {
                if (item.embedding.length !== this.dimensions) {
                    throw new Error(
                        `OpenAI embedding dimension mismatch: expected ${this.dimensions}, got ${item.embedding.length}`,
                    );
                }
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

    async embedQuery(text: string): Promise<number[]> {
        const { vectors } = await this.embedTexts([text], { taskType: 'query' });
        const vector = vectors[0];
        if (!vector) {
            throw new Error('OpenAI embedding returned no vector for query');
        }
        return vector;
    }
}
