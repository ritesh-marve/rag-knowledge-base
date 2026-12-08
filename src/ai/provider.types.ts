export interface EmbeddingResult {
    vectors: number[][];
    model: string;
    totalTokens: number;
}

export interface EmbeddingProvider {
    embedTexts(texts: string[]): Promise<EmbeddingResult>;
}