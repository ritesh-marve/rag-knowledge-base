import { createAnswerProvider } from '../../ai/answer-provider.factory.js';
import type { AnswerProvider } from '../../ai/provider.types.js';
import { AppError } from '../../shared/error.js';
import { retrieveRelevantChunks } from '../retrieval/retrieval.service.js';
import type { RetrievalResult } from '../retrieval/retrieval.types.js';
import {
    createConversation,
    findConversationInWorkspace,
    listConversationMessages,
    listRecentHistory,
    saveQuestionAndAnswer,
    type ConversationMessageView,
    type ConversationRecord,
} from './conversation.repository.js';

export type AnswerSseEvent =
    | { event: 'answer.delta'; data: { text: string } }
    | {
          event: 'citation';
          data: {
              documentId: string;
              documentName: string;
              pageNumber: number | null;
              sectionTitle: string | null;
              excerpt: string;
          };
      }
    | {
          event: 'answer.completed';
          data: { messageId: string; latencyMs: number };
      }
    | {
          event: 'answer.refused';
          data: { code: 'INSUFFICIENT_EVIDENCE'; message: string };
      };

export interface ConversationServiceDeps {
    createConversation: typeof createConversation;
    findConversationInWorkspace: typeof findConversationInWorkspace;
    listConversationMessages: typeof listConversationMessages;
    listRecentHistory: typeof listRecentHistory;
    saveQuestionAndAnswer: typeof saveQuestionAndAnswer;
    retrieve: (
        workspaceId: string,
        question: string,
    ) => Promise<RetrievalResult>;
    getAnswerProvider: () => AnswerProvider;
}

const INSUFFICIENT_EVIDENCE_MESSAGE =
    'I could not find enough evidence in this workspace.';
const MAX_EXCERPT_LENGTH = 240;

function defaultDeps(): ConversationServiceDeps {
    let answerProvider: AnswerProvider | null = null;
    return {
        createConversation,
        findConversationInWorkspace,
        listConversationMessages,
        listRecentHistory,
        saveQuestionAndAnswer,
        retrieve: (workspaceId, question) =>
            retrieveRelevantChunks(workspaceId, question),
        getAnswerProvider: () => {
            if (!answerProvider) {
                answerProvider = createAnswerProvider();
            }
            return answerProvider;
        },
    };
}

function makeExcerpt(content: string): string {
    const normalized = content.replace(/\s+/g, ' ').trim();
    if (normalized.length <= MAX_EXCERPT_LENGTH) {
        return normalized;
    }
    return `${normalized.slice(0, MAX_EXCERPT_LENGTH - 3)}...`;
}

function selectCitedChunks<T>(answer: string, chunks: T[]): T[] {
    const referenced = new Set<number>();
    for (const match of answer.matchAll(/\[S(\d+)\]/g)) {
        const idx = Number(match[1]);
        if (Number.isInteger(idx) && idx >= 1 && idx <= chunks.length) {
            referenced.add(idx);
        }
    }

    if (referenced.size === 0) {
        return [];
    }

    return chunks.filter((_, index) => referenced.has(index + 1));
}

export async function createOrResumeConversation(
    input: {
        workspaceId: string;
        clerkUserId: string;
        conversationId?: string;
        title?: string;
    },
    deps: ConversationServiceDeps = defaultDeps(),
): Promise<ConversationRecord> {
    if (input.conversationId) {
        const existing = await deps.findConversationInWorkspace(
            input.conversationId,
            input.workspaceId,
        );
        if (!existing) {
            throw new AppError(
                404,
                'CONVERSATION_NOT_FOUND',
                'Conversation not found',
            );
        }
        return existing;
    }

    return deps.createConversation({
        workspaceId: input.workspaceId,
        createdBy: input.clerkUserId,
        title: input.title ?? null,
    });
}

export async function getConversationMessages(
    input: {
        workspaceId: string;
        conversationId: string;
    },
    deps: ConversationServiceDeps = defaultDeps(),
): Promise<ConversationMessageView[]> {
    const conversation = await deps.findConversationInWorkspace(
        input.conversationId,
        input.workspaceId,
    );
    if (!conversation) {
        throw new AppError(
            404,
            'CONVERSATION_NOT_FOUND',
            'Conversation not found',
        );
    }

    return deps.listConversationMessages(
        input.conversationId,
        input.workspaceId,
    );
}

export async function* streamConversationAnswer(
    input: {
        workspaceId: string;
        conversationId: string;
        question: string;
        signal?: AbortSignal;
    },
    deps: ConversationServiceDeps = defaultDeps(),
): AsyncIterable<AnswerSseEvent> {
    const startedAt = Date.now();

    const conversation = await deps.findConversationInWorkspace(
        input.conversationId,
        input.workspaceId,
    );
    if (!conversation) {
        throw new AppError(
            404,
            'CONVERSATION_NOT_FOUND',
            'Conversation not found',
        );
    }

    const retrieval = await deps.retrieve(input.workspaceId, input.question);
    if (!retrieval.hasSufficientEvidence || retrieval.chunks.length === 0) {
        const latencyMs = Date.now() - startedAt;
        await deps.saveQuestionAndAnswer({
            workspaceId: input.workspaceId,
            conversationId: input.conversationId,
            question: input.question,
            answer: INSUFFICIENT_EVIDENCE_MESSAGE,
            model: null,
            latencyMs,
            inputTokens: null,
            outputTokens: null,
            citations: [],
        });

        yield {
            event: 'answer.refused',
            data: {
                code: 'INSUFFICIENT_EVIDENCE',
                message: INSUFFICIENT_EVIDENCE_MESSAGE,
            },
        };
        return;
    }

    const history = await deps.listRecentHistory(
        input.conversationId,
        input.workspaceId,
    );

    const provider = deps.getAnswerProvider();
    let fullAnswer = '';
    let model: string | null = null;
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;

    for await (const event of provider.streamAnswer({
        question: input.question,
        chunks: retrieval.chunks,
        history,
        signal: input.signal,
    })) {
        if (event.type === 'delta') {
            fullAnswer += event.text;
            yield {
                event: 'answer.delta',
                data: { text: event.text },
            };
        } else {
            model = event.model;
            inputTokens = event.inputTokens;
            outputTokens = event.outputTokens;
        }
    }

    const citedChunks = selectCitedChunks(fullAnswer, retrieval.chunks);

    const citationsToSave = citedChunks.map((chunk, index) => ({
        chunkId: chunk.chunkId,
        rank: index + 1,
        excerpt: makeExcerpt(chunk.content),
    }));

    for (const [index, chunk] of citedChunks.entries()) {
        yield {
            event: 'citation',
            data: {
                documentId: chunk.documentId,
                documentName: chunk.documentName,
                pageNumber: chunk.pageNumber,
                sectionTitle: chunk.sectionTitle,
                excerpt: citationsToSave[index]!.excerpt,
            },
        };
    }

    const latencyMs = Date.now() - startedAt;
    const { assistantMessageId } = await deps.saveQuestionAndAnswer({
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        question: input.question,
        answer: fullAnswer,
        model,
        latencyMs,
        inputTokens,
        outputTokens,
        citations: citationsToSave,
    });

    yield {
        event: 'answer.completed',
        data: {
            messageId: assistantMessageId,
            latencyMs,
        },
    };
}
