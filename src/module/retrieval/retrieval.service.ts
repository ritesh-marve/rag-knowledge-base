import { createEmbeddingProvider } from '../../ai/embedding-provider.factory.js';
import type { EmbeddingProvider } from '../../ai/provider.types.js';
import {
    searchFtsChunks,
    searchVectorChunks,
} from './retrieval.repository.js';
import type {
    FtsSearchCandidate,
    RetrievalOptions,
    RetrievalResult,
    RetrievedChunk,
    VectorSearchCandidate,
} from './retrieval.types.js';

export interface RetrievalDeps {
    embedQuery: (text: string) => Promise<number[]>;
    searchVector: (
        workspaceId: string,
        queryEmbedding: number[],
        limit: number,
    ) => Promise<VectorSearchCandidate[]>;
    searchFts: (
        workspaceId: string,
        queryText: string,
        limit: number,
    ) => Promise<FtsSearchCandidate[]>;
}

const DEFAULT_TOP_K = 6;
const DEFAULT_CANDIDATE_LIMIT = 20;
const DEFAULT_MIN_VECTOR_SIMILARITY = 0.55;
const DEFAULT_RRF_K = 60;
const DEFAULT_VECTOR_WEIGHT = 0.7;
const DEFAULT_FTS_WEIGHT = 0.3;

function defaultDeps(): RetrievalDeps {
    let provider: EmbeddingProvider | null = null;
    return {
        embedQuery: async (text: string) => {
            if (!provider) {
                provider = createEmbeddingProvider();
            }
            return provider.embedQuery(text);
        },
        searchVector: searchVectorChunks,
        searchFts: searchFtsChunks,
    };
}

export function fuseHybridResults(
    vectorCandidates: VectorSearchCandidate[],
    ftsCandidates: FtsSearchCandidate[],
    options: RetrievalOptions = {},
): RetrievalResult {
    const topK = options.topK ?? DEFAULT_TOP_K;
    const minVectorSimilarity =
        options.minVectorSimilarity ?? DEFAULT_MIN_VECTOR_SIMILARITY;
    const rrfK = options.rrfK ?? DEFAULT_RRF_K;
    const vectorWeight = options.vectorWeight ?? DEFAULT_VECTOR_WEIGHT;
    const ftsWeight = options.ftsWeight ?? DEFAULT_FTS_WEIGHT;

    const merged = new Map<string, RetrievedChunk>();

    vectorCandidates.forEach((candidate, index) => {
        const rrf = vectorWeight * (1 / (rrfK + index + 1));
        merged.set(candidate.chunkId, {
            chunkId: candidate.chunkId,
            documentId: candidate.documentId,
            documentName: candidate.documentName,
            chunkIndex: candidate.chunkIndex,
            content: candidate.content,
            pageNumber: candidate.pageNumber,
            sectionTitle: candidate.sectionTitle,
            vectorScore: candidate.vectorScore,
            ftsScore: 0,
            score: rrf,
        });
    });

    ftsCandidates.forEach((candidate, index) => {
        const rrf = ftsWeight * (1 / (rrfK + index + 1));
        const existing = merged.get(candidate.chunkId);
        if (existing) {
            existing.ftsScore = candidate.ftsScore;
            existing.score += rrf;
            return;
        }

        merged.set(candidate.chunkId, {
            chunkId: candidate.chunkId,
            documentId: candidate.documentId,
            documentName: candidate.documentName,
            chunkIndex: candidate.chunkIndex,
            content: candidate.content,
            pageNumber: candidate.pageNumber,
            sectionTitle: candidate.sectionTitle,
            vectorScore: 0,
            ftsScore: candidate.ftsScore,
            score: rrf,
        });
    });

    const ranked = Array.from(merged.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);

    if (ranked.length === 0) {
        return { chunks: [], hasSufficientEvidence: false };
    }

    const bestVectorScore = Math.max(...ranked.map((c) => c.vectorScore));
    const bestFtsScore = Math.max(...ranked.map((c) => c.ftsScore));
    const hasSufficientEvidence =
        bestVectorScore >= minVectorSimilarity || bestFtsScore > 0;

    return {
        chunks: hasSufficientEvidence ? ranked : [],
        hasSufficientEvidence,
    };
}

export async function retrieveRelevantChunks(
    workspaceId: string,
    question: string,
    options: RetrievalOptions = {},
    deps: RetrievalDeps = defaultDeps(),
): Promise<RetrievalResult> {
    const trimmed = question.trim();
    if (!trimmed) {
        return { chunks: [], hasSufficientEvidence: false };
    }

    const candidateLimit = options.candidateLimit ?? DEFAULT_CANDIDATE_LIMIT;
    const queryEmbedding = await deps.embedQuery(trimmed);

    const [vectorCandidates, ftsCandidates] = await Promise.all([
        deps.searchVector(workspaceId, queryEmbedding, candidateLimit),
        deps.searchFts(workspaceId, trimmed, candidateLimit),
    ]);

    return fuseHybridResults(vectorCandidates, ftsCandidates, options);
}
