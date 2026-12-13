import type {
    EmbeddingProvider,
    EmbeddingResult,
    EmbedTextsOptions,
} from './provider.types.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const BATCH_SIZE = 32;
const DEFAULT_DIMENSIONS = 1536;
const TIMEOUT_MS = 30_000;

type GeminiBatchResponse = {
    embeddings?: Array<{ values: number[] }>;
    error?: { message?: string };
};

export class GeminiEmbeddingProvider implements EmbeddingProvider {
    private readonly model: string;
    private readonly endpoint: string;

    constructor(
        private readonly apiKey: string,
        model = 'gemini-embedding-001',
        private readonly dimensions = DEFAULT_DIMENSIONS,
    ) {
        if (!apiKey) {
            throw new Error('GEMINI_API_KEY is required');
        }
        if (!Number.isInteger(dimensions) || dimensions <= 0) {
            throw new Error(`Invalid embedding dimensions: ${dimensions}`);
        }

        this.model = model.startsWith('models/') ? model.slice('models/'.length) : model;
        this.endpoint = `${BASE}/models/${this.model}:batchEmbedContents`;
    }

    async embedTexts(texts: string[], options?: EmbedTextsOptions): Promise<EmbeddingResult> {
        if (texts.length === 0) {
            return { vectors: [], model: this.model, totalTokens: 0 };
        }

        const taskType =
            options?.taskType === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT';
        const vectors: number[][] = [];

        for (let i = 0; i < texts.length; i += BATCH_SIZE) {
            const batch = texts.slice(i, i + BATCH_SIZE);

            const response = await fetch(this.endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': this.apiKey,
                },
                body: JSON.stringify({
                    requests: batch.map((text) => ({
                        model: `models/${this.model}`,
                        content: { parts: [{ text }] },
                        taskType,
                        outputDimensionality: this.dimensions,
                    })),
                }),
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });

            const data = (await response.json().catch(() => null)) as GeminiBatchResponse | null;

            if (!response.ok) {
                throw new Error(
                    `Gemini embedding failed (${response.status}): ${data?.error?.message ?? response.statusText}`,
                );
            }

            const embeddings = data?.embeddings;
            if (!embeddings || embeddings.length !== batch.length) {
                throw new Error('Gemini embedding count mismatch');
            }

            for (const embedding of embeddings) {
                if (!Array.isArray(embedding.values) || embedding.values.length !== this.dimensions) {
                    throw new Error(
                        `Gemini embedding dimension mismatch: expected ${this.dimensions}, got ${embedding.values?.length ?? 0}`,
                    );
                }
                vectors.push(embedding.values);
            }
        }

        return { vectors, model: this.model, totalTokens: 0 };
    }

    async embedQuery(text: string): Promise<number[]> {
        const { vectors } = await this.embedTexts([text], { taskType: 'query' });
        const vector = vectors[0];
        if (!vector) {
            throw new Error('Gemini embedding returned no vector for query');
        }
        return vector;
    }
}
