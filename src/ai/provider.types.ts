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

export interface AnswerContextChunk {
    chunkId: string;
    documentId: string;
    documentName: string;
    pageNumber: number | null;
    sectionTitle: string | null;
    content: string;
}

export interface GenerateAnswerInput {
    question: string;
    chunks: AnswerContextChunk[];
    history?: Array<{
        role: 'user' | 'assistant';
        content: string;
    }>;
    signal?: AbortSignal;
}

export type AnswerStreamEvent =
    | { type: 'delta'; text: string }
    | {
          type: 'done';
          model: string;
          inputTokens: number | null;
          outputTokens: number | null;
      };

export interface AnswerProvider {
    streamAnswer(input: GenerateAnswerInput): AsyncIterable<AnswerStreamEvent>;
}