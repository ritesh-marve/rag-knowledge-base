export type EmbeddingTaskType = 'document' | 'query';

export interface EmbedTextsOptions {
    taskType?: EmbeddingTaskType;
}

export interface EmbeddingResult {
    vectors: number[][];
    model: string;
    totalTokens: number;
}

export interface EmbeddingProvider {
    embedTexts(texts: string[], options?: EmbedTextsOptions): Promise<EmbeddingResult>;
    embedQuery(text: string): Promise<number[]>;
}