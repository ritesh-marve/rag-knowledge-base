export interface RetrievedChunk {
    chunkId: string;
    documentId: string;
    documentName: string;
    chunkIndex: number;
    content: string;
    pageNumber: number | null;
    sectionTitle: string | null;
    vectorScore: number;
    ftsScore: number;
    score: number;
}

export interface VectorSearchCandidate {
    chunkId: string;
    documentId: string;
    documentName: string;
    chunkIndex: number;
    content: string;
    pageNumber: number | null;
    sectionTitle: string | null;
    vectorScore: number;
}

export interface FtsSearchCandidate {
    chunkId: string;
    documentId: string;
    documentName: string;
    chunkIndex: number;
    content: string;
    pageNumber: number | null;
    sectionTitle: string | null;
    ftsScore: number;
}

export interface RetrievalOptions {
    topK?: number;
    candidateLimit?: number;
    minVectorSimilarity?: number;
    rrfK?: number;
    vectorWeight?: number;
    ftsWeight?: number;
}

export interface RetrievalResult {
    chunks: RetrievedChunk[];
    hasSufficientEvidence: boolean;
}
