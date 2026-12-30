import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type {
    AnswerContextChunk,
    AnswerProvider,
    GenerateAnswerInput,
} from '../../ai/provider.types.js';
import { chunkExtractedUnits, type TextChunk } from '../../ingestion/chunker.js';
import { extractDocumentText } from '../../ingestion/extractors/index.js';
import {
    buildCitationRetryQuestion,
    isModelRefusal,
    selectCitedChunks,
} from '../retrieval/citations.js';
import { fuseHybridResults } from '../retrieval/retrieval.service.js';
import type {
    FtsSearchCandidate,
    RetrievalResult,
    RetrievedChunk,
    VectorSearchCandidate,
} from '../retrieval/retrieval.types.js';
import {
    aggregateEvalMetrics,
    scoreCitationCorrectness,
    scoreRefusal,
    scoreRequiredFacts,
    scoreRetrievalRecall,
} from './eval.scoring.js';
import {
    DEFAULT_EVAL_THRESHOLDS,
    type CaseEvalResult,
    type EvalCitation,
    type EvalReport,
    type EvalThresholds,
    type GoldenCase,
} from './eval.types.js';

const INSUFFICIENT_EVIDENCE_MESSAGE =
    'I could not find enough evidence in this workspace.';

export interface EvalServiceDeps {
    mode: 'offline' | 'live';
    resolveWorkspaceId: (workspaceFixture: string) => Promise<string>;
    retrieve: (
        workspaceId: string,
        question: string,
    ) => Promise<{ result: RetrievalResult; embeddingTokens?: number }>;
    getAnswerProvider: () => AnswerProvider;
}

function toEvalCitations(chunks: RetrievedChunk[]): EvalCitation[] {
    return chunks.map((chunk) => ({
        chunkId: chunk.chunkId,
        documentId: chunk.documentId,
        documentName: chunk.documentName,
        pageNumber: chunk.pageNumber,
        sectionTitle: chunk.sectionTitle,
    }));
}

export async function evaluateCase(
    testCase: GoldenCase,
    deps: EvalServiceDeps,
    thresholds: EvalThresholds = DEFAULT_EVAL_THRESHOLDS,
): Promise<CaseEvalResult> {
    const startedAt = Date.now();
    const workspaceId = await deps.resolveWorkspaceId(
        testCase.workspaceFixture,
    );

    const retrievalStart = Date.now();
    const { result: retrieval, embeddingTokens = 0 } = await deps.retrieve(
        workspaceId,
        testCase.question,
    );
    const retrievalLatencyMs = Date.now() - retrievalStart;

    const retrievedChunkIds = retrieval.chunks.map((c) => c.chunkId);
    const retrievedDocuments = retrieval.chunks.map((c) => c.documentName);

    let answer = INSUFFICIENT_EVIDENCE_MESSAGE;
    let refused = false;
    let model: string | null = null;
    let inputTokens = 0;
    let outputTokens = 0;
    let citations: EvalCitation[] = [];

    if (!retrieval.hasSufficientEvidence || retrieval.chunks.length === 0) {
        refused = true;
    } else {
        const provider = deps.getAnswerProvider();
        const topKChunks = retrieval.chunks.slice(0, thresholds.topK);

        const collectAnswer = async (promptQuestion: string) => {
            let text = '';
            for await (const event of provider.streamAnswer({
                question: promptQuestion,
                chunks: retrieval.chunks,
            })) {
                if (event.type === 'delta') {
                    text += event.text;
                } else {
                    model = event.model;
                    inputTokens += event.inputTokens ?? 0;
                    outputTokens += event.outputTokens ?? 0;
                }
            }
            return text.trim();
        };

        answer = await collectAnswer(testCase.question);

        let modelRefused = isModelRefusal(answer);
        let citedChunks = modelRefused
            ? []
            : selectCitedChunks(answer, topKChunks);

        if (!modelRefused && citedChunks.length === 0) {
            const retriedAnswer = await collectAnswer(
                buildCitationRetryQuestion(testCase.question, answer),
            );
            const retriedRefused = isModelRefusal(retriedAnswer);
            const retriedCited = retriedRefused
                ? []
                : selectCitedChunks(retriedAnswer, topKChunks);

            if (retriedRefused || retriedCited.length > 0) {
                answer = retriedAnswer;
                modelRefused = retriedRefused;
                citedChunks = retriedCited;
            }
        }

        // Citations are only valid when the model did not refuse and when they
        // refer to chunks in the retrieved top-K context.
        citations = toEvalCitations(citedChunks);
        refused = modelRefused;
    }

    const totalLatencyMs = Date.now() - startedAt;

    const retrievalRecallHit = scoreRetrievalRecall(
        retrievedDocuments,
        testCase.expectedDocument,
        thresholds.topK,
    );
    const citationCorrect = scoreCitationCorrectness(
        citations,
        retrieval.chunks,
        testCase.expectedDocument,
        testCase.mustRefuse,
    );
    const { matchedFacts, missingFacts, coverage } = scoreRequiredFacts(
        answer,
        testCase.expectedFacts,
        testCase.mustRefuse,
    );
    const refusalOutcome = scoreRefusal(refused, testCase.mustRefuse);

    return {
        id: testCase.id,
        workspaceFixture: testCase.workspaceFixture,
        category:
            testCase.category ??
            (testCase.mustRefuse ? 'unanswerable' : 'answerable'),
        question: testCase.question,
        mustRefuse: testCase.mustRefuse,
        refused,
        expectedDocument: testCase.expectedDocument,
        retrievedChunkIds,
        retrievedDocuments,
        citations,
        answer,
        expectedFacts: testCase.expectedFacts,
        matchedFacts,
        missingFacts,
        retrievalRecallHit,
        citationCorrect,
        factCoverage: coverage,
        refusalOutcome,
        retrievalLatencyMs,
        totalLatencyMs,
        model,
        inputTokens,
        outputTokens,
        embeddingTokens,
    };
}

export async function runEvaluation(
    cases: GoldenCase[],
    deps: EvalServiceDeps,
    thresholds: EvalThresholds = DEFAULT_EVAL_THRESHOLDS,
): Promise<EvalReport> {
    const results: CaseEvalResult[] = [];
    for (const testCase of cases) {
        results.push(await evaluateCase(testCase, deps, thresholds));
    }

    const summary = aggregateEvalMetrics(results, thresholds);
    const createdAt = new Date().toISOString();
    const runId = `eval-${createdAt.replace(/[:.]/g, '-')}`;

    return {
        runId,
        mode: deps.mode,
        createdAt,
        thresholds,
        summary,
        cases: results,
    };
}

const STOPWORDS = new Set([
    'a',
    'an',
    'and',
    'are',
    'as',
    'at',
    'be',
    'by',
    'can',
    'do',
    'does',
    'for',
    'from',
    'how',
    'i',
    'in',
    'is',
    'it',
    'long',
    'many',
    'much',
    'name',
    'of',
    'on',
    'or',
    'take',
    'the',
    'they',
    'to',
    'what',
    'when',
    'which',
    'who',
    'with',
]);

const OFFLINE_REFUSAL_THRESHOLD = 0.28;
const OFFLINE_VECTOR_CANDIDATE_MIN = 0.12;
const OFFLINE_FTS_CANDIDATE_MIN = 0.2;

function stemToken(token: string): string {
    const normalized =
        token.startsWith('non-') && token.length > 5 ? token.slice(4) : token;
    if (normalized.length <= 4) return normalized;
    if (normalized.endsWith('able') && normalized.length > 6)
        return normalized.slice(0, -4);
    if (normalized.endsWith('ies')) return `${normalized.slice(0, -3)}y`;
    if (normalized.endsWith('ing')) return normalized.slice(0, -3);
    if (normalized.endsWith('ed')) return normalized.slice(0, -2);
    if (normalized.endsWith('es')) return normalized.slice(0, -2);
    if (normalized.endsWith('s') && !normalized.endsWith('ss'))
        return normalized.slice(0, -1);
    return normalized;
}

function tokenize(text: string): string[] {
    return text
        .toLowerCase()
        .replace(/[*_`]/g, '')
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9$:-]+/g, ' ')
        .split(/\s+/)
        .map((token) => stemToken(token))
        .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function getOfflineRefusalThreshold(): number {
    return OFFLINE_REFUSAL_THRESHOLD;
}

function lacksRequestedAttribute(queryTokens: string[], docText: string): boolean {
    const lowerDoc = docText.toLowerCase();
    const tokenSet = new Set(queryTokens);
    if (
        (tokenSet.has('percentage') || tokenSet.has('percent')) &&
        !lowerDoc.includes('%') &&
        !lowerDoc.includes('percent')
    ) {
        return true;
    }
    if (tokenSet.has('address') && !lowerDoc.includes('address')) {
        return true;
    }
    return false;
}

interface OfflineIndexStats {
    documentCount: number;
    documentFrequency: Map<string, number>;
}

function buildOfflineIndexStats(chunks: IndexedFixtureChunk[]): OfflineIndexStats {
    const documentFrequency = new Map<string, number>();
    for (const chunk of chunks) {
        const uniqueTokens = new Set(tokenize(chunk.content));
        for (const token of uniqueTokens) {
            documentFrequency.set(
                token,
                (documentFrequency.get(token) ?? 0) + 1,
            );
        }
    }
    return { documentCount: chunks.length, documentFrequency };
}

function inverseDocumentFrequency(
    token: string,
    stats: OfflineIndexStats,
): number {
    const frequency = stats.documentFrequency.get(token) ?? 0;
    return Math.log((stats.documentCount + 1) / (frequency + 1)) + 1;
}

function scoreOfflineSimilarity(
    queryTokens: string[],
    docText: string,
    stats?: OfflineIndexStats,
): number {
    if (queryTokens.length === 0) return 0;
    if (lacksRequestedAttribute(queryTokens, docText)) return 0;
    const docTokens = new Set(tokenize(docText));
    const uniqueQueryTokens = [...new Set(queryTokens)];
    const totalWeight = uniqueQueryTokens.reduce(
        (sum, token) => sum + (stats ? inverseDocumentFrequency(token, stats) : 1),
        0,
    );
    if (totalWeight === 0) return 0;

    const matchedWeight = uniqueQueryTokens.reduce(
        (sum, token) =>
            sum +
            (docTokens.has(token)
                ? stats
                    ? inverseDocumentFrequency(token, stats)
                    : 1
                : 0),
        0,
    );
    const normalizedQuery = queryTokens.join(' ');
    const normalizedDocument = tokenize(docText).join(' ');
    const phraseBonus = normalizedDocument.includes(normalizedQuery)
        ? 0.15
        : 0;
    return Math.min(1, matchedWeight / totalWeight + phraseBonus);
}

interface IndexedFixtureChunk {
    chunkId: string;
    documentId: string;
    documentName: string;
    chunkIndex: number;
    content: string;
    pageNumber: number | null;
    sectionTitle: string | null;
}

const FIXTURE_CONTENT_TYPES: Record<string, string> = {
    '.md': 'text/markdown',
    '.txt': 'text/plain',
    '.pdf': 'application/pdf',
};

export function inferFixtureContentType(filename: string): string | null {
    const ext = path.extname(filename).toLowerCase();
    return FIXTURE_CONTENT_TYPES[ext] ?? null;
}

export interface LoadedFixtureDocument {
    filename: string;
    contentType: string;
    sizeBytes: number;
    chunks: TextChunk[];
}

export async function loadFixtureDocuments(
    fixtureDir: string,
): Promise<LoadedFixtureDocument[]> {
    const entries = (await readdir(fixtureDir, { withFileTypes: true }))
        .filter((e) => e.isFile() && inferFixtureContentType(e.name) !== null)
        .sort((a, b) => a.name.localeCompare(b.name));

    const docs: LoadedFixtureDocument[] = [];
    for (const entry of entries) {
        const contentType = inferFixtureContentType(entry.name);
        if (!contentType) continue;

        const bytes = await readFile(path.join(fixtureDir, entry.name));
        const units = await extractDocumentText(
            contentType,
            new Uint8Array(bytes),
        );
        const chunks = chunkExtractedUnits(units);

        docs.push({
            filename: entry.name,
            contentType,
            sizeBytes: bytes.byteLength,
            chunks,
        });
    }

    return docs;
}

async function loadFixtureChunks(
    fixtureDir: string,
): Promise<IndexedFixtureChunk[]> {
    const docs = await loadFixtureDocuments(fixtureDir);
    const allChunks: IndexedFixtureChunk[] = [];

    for (const doc of docs) {
        const documentId = `fixture-${doc.filename}`;
        for (const chunk of doc.chunks) {
            allChunks.push({
                chunkId: `${documentId}-chunk-${chunk.chunkIndex}`,
                documentId,
                documentName: doc.filename,
                chunkIndex: chunk.chunkIndex,
                content: chunk.content,
                pageNumber: chunk.pageNumber,
                sectionTitle: chunk.sectionTitle,
            });
        }
    }

    return allChunks;
}

function createDeterministicAnswerProvider(
    scoreChunk: (
        question: string,
        chunk: AnswerContextChunk,
    ) => { score: number; threshold: number },
): AnswerProvider {
    return {
        async *streamAnswer(input: GenerateAnswerInput) {
            const scored = input.chunks.map((chunk, index) => {
                const { score, threshold } = scoreChunk(input.question, chunk);
                return {
                    label: `S${index + 1}`,
                    chunk,
                    score,
                    threshold,
                };
            });

            const best = scored
                .filter((s) => s.score >= s.threshold)
                .sort((a, b) => b.score - a.score);

            const text =
                best.length === 0
                    ? 'There is insufficient evidence in the workspace documents to answer this question.'
                    : best
                          .map((item) => `${item.chunk.content} [${item.label}]`)
                          .join('\n\n');

            yield { type: 'delta', text };
            yield {
                type: 'done',
                model: 'deterministic-offline-eval',
                inputTokens: 0,
                outputTokens: 0,
            };
        },
    };
}

export function createOfflineFixtureEvalDeps(
    fixturesRoot = path.resolve(process.cwd(), 'eval', 'fixtures'),
): EvalServiceDeps {
    const cache = new Map<
        string,
        { chunks: IndexedFixtureChunk[]; stats: OfflineIndexStats }
    >();
    const chunkStats = new Map<string, OfflineIndexStats>();
    const scoreChunk = (
        question: string,
        chunk: AnswerContextChunk,
    ): { score: number; threshold: number } => {
        const queryTokens = tokenize(question);
        const stats = chunkStats.get(chunk.chunkId);
        return {
            score: scoreOfflineSimilarity(queryTokens, chunk.content, stats),
            threshold: getOfflineRefusalThreshold(),
        };
    };
    const provider = createDeterministicAnswerProvider(scoreChunk);

    return {
        mode: 'offline',
        resolveWorkspaceId: async (workspaceFixture) => workspaceFixture,
        retrieve: async (workspaceFixture, question) => {
            let indexed = cache.get(workspaceFixture);
            if (!indexed) {
                const chunks = await loadFixtureChunks(
                    path.join(fixturesRoot, workspaceFixture),
                );
                indexed = { chunks, stats: buildOfflineIndexStats(chunks) };
                cache.set(workspaceFixture, indexed);
                for (const chunk of chunks) {
                    chunkStats.set(chunk.chunkId, indexed.stats);
                }
            }

            const queryTokens = tokenize(question);
            const vectorCandidates: VectorSearchCandidate[] = [];
            const ftsCandidates: FtsSearchCandidate[] = [];
            let bestRawScore = 0;

            for (const chunk of indexed.chunks) {
                const sim = scoreOfflineSimilarity(
                    queryTokens,
                    chunk.content,
                    indexed.stats,
                );
                if (sim > bestRawScore) {
                    bestRawScore = sim;
                }
                if (sim >= OFFLINE_VECTOR_CANDIDATE_MIN) {
                    vectorCandidates.push({
                        ...chunk,
                        vectorScore: Math.min(0.99, 0.45 + sim * 0.55),
                    });
                }
                if (sim >= OFFLINE_FTS_CANDIDATE_MIN) {
                    ftsCandidates.push({
                        ...chunk,
                        ftsScore: sim,
                    });
                }
            }

            vectorCandidates.sort((a, b) => b.vectorScore - a.vectorScore);
            ftsCandidates.sort((a, b) => b.ftsScore - a.ftsScore);

            const fused = fuseHybridResults(vectorCandidates, ftsCandidates, {
                topK: 6,
                minVectorSimilarity: 0.65,
            });
            const refusalThreshold = getOfflineRefusalThreshold();
            const hasStrictEvidence =
                bestRawScore >= refusalThreshold && fused.chunks.length > 0;

            return {
                result: {
                    chunks: hasStrictEvidence ? fused.chunks : [],
                    hasSufficientEvidence: hasStrictEvidence,
                },
                embeddingTokens: 0,
            };
        },
        getAnswerProvider: () => provider,
    };
}
