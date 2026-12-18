import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/api/app.js';
import {
    streamConversationAnswer,
    type AnswerSseEvent,
    type ConversationServiceDeps,
} from '../src/module/conversations/conversation.service.js';
import type { AnswerProvider } from '../src/ai/provider.types.js';

const WORKSPACE_A = '11111111-1111-4111-8111-111111111111';
const CONVERSATION_ID = '33333333-3333-4333-8333-333333333333';
const DOC_ID = '22222222-2222-4222-8222-222222222222';
const CHUNK_ID = '44444444-4444-4444-8444-444444444444';
const MESSAGE_ID = '55555555-5555-4555-8555-555555555555';

function makeServiceDeps(
    overrides: Partial<ConversationServiceDeps> = {},
): ConversationServiceDeps {
    const provider: AnswerProvider = {
        async *streamAnswer() {
            yield { type: 'delta', text: 'You get ' };
            yield { type: 'delta', text: '20 days of leave [S1].' };
            yield {
                type: 'done',
                model: 'gpt-4o-mini',
                inputTokens: 120,
                outputTokens: 15,
            };
        },
    };

    return {
        createConversation: vi.fn().mockResolvedValue({
            id: CONVERSATION_ID,
            workspaceId: WORKSPACE_A,
            createdBy: 'user_2',
            title: 'Leave policy',
            createdAt: new Date('2026-12-13T00:00:00Z'),
        }),
        findConversationInWorkspace: vi.fn().mockResolvedValue({
            id: CONVERSATION_ID,
            workspaceId: WORKSPACE_A,
            createdBy: 'user_2',
            title: 'Leave policy',
            createdAt: new Date('2026-12-13T00:00:00Z'),
        }),
        listConversationMessages: vi.fn().mockResolvedValue([]),
        listRecentHistory: vi.fn().mockResolvedValue([]),
        saveQuestionAndAnswer: vi.fn().mockResolvedValue({
            assistantMessageId: MESSAGE_ID,
        }),
        retrieve: vi.fn().mockResolvedValue({
            hasSufficientEvidence: true,
            chunks: [
                {
                    chunkId: CHUNK_ID,
                    documentId: DOC_ID,
                    documentName: 'handbook.pdf',
                    chunkIndex: 0,
                    content: 'Employees receive 20 days of paid annual leave.',
                    pageNumber: 3,
                    sectionTitle: null,
                    vectorScore: 0.91,
                    ftsScore: 0.6,
                    score: 0.016,
                },
            ],
        }),
        getAnswerProvider: () => provider,
        ...overrides,
    };
}

function makeTestApp(options: {
    rateLimitCount?: number;
    serviceDeps?: ConversationServiceDeps;
} = {}) {
    const deps = options.serviceDeps ?? makeServiceDeps();
    let hits = 0;

    return createApp({
        checkDatabaseHealth: async () => true,
        auth: {
            verifyToken: async (token) => {
                if (token === 'member-token') {
                    return {
                        clerkUserId: 'user_2',
                        clerkOrgId: 'org_a',
                        orgRole: 'org:member',
                    };
                }
                throw new Error('bad token');
            },
            resolveWorkspace: async () => WORKSPACE_A,
        },
        conversations: {
            createOrResumeConversation: (input) =>
                import('../src/module/conversations/conversation.service.js').then(
                    (m) => m.createOrResumeConversation(input, deps),
                ),
            getConversationMessages: (input) =>
                import('../src/module/conversations/conversation.service.js').then(
                    (m) => m.getConversationMessages(input, deps),
                ),
            streamConversationAnswer: (input) =>
                streamConversationAnswer(input, deps),
            rateLimit: {
                maxRequests: 2,
                windowSeconds: 60,
                store: {
                    increment: async () => {
                        hits += 1;
                        return options.rateLimitCount ?? hits;
                    },
                },
            },
        },
    });
}

describe('streamConversationAnswer service', () => {
    it('streams deltas, citations, and completed event and persists answer', async () => {
        const deps = makeServiceDeps();
        const events: AnswerSseEvent[] = [];

        for await (const event of streamConversationAnswer(
            {
                workspaceId: WORKSPACE_A,
                conversationId: CONVERSATION_ID,
                question: 'How many leave days do we get?',
            },
            deps,
        )) {
            events.push(event);
        }

        expect(events.map((e) => e.event)).toEqual([
            'answer.delta',
            'answer.delta',
            'citation',
            'answer.completed',
        ]);

        expect(events[2]).toEqual({
            event: 'citation',
            data: {
                documentId: DOC_ID,
                documentName: 'handbook.pdf',
                pageNumber: 3,
                sectionTitle: null,
                excerpt: 'Employees receive 20 days of paid annual leave.',
            },
        });

        expect(deps.saveQuestionAndAnswer).toHaveBeenCalledWith(
            expect.objectContaining({
                workspaceId: WORKSPACE_A,
                conversationId: CONVERSATION_ID,
                question: 'How many leave days do we get?',
                answer: 'You get 20 days of leave [S1].',
                model: 'gpt-4o-mini',
                inputTokens: 120,
                outputTokens: 15,
                citations: [
                    {
                        chunkId: CHUNK_ID,
                        rank: 1,
                        excerpt: 'Employees receive 20 days of paid annual leave.',
                    },
                ],
            }),
        );
    });

    it('refuses with INSUFFICIENT_EVIDENCE when retrieval has no sufficient evidence', async () => {
        const deps = makeServiceDeps({
            retrieve: vi.fn().mockResolvedValue({
                hasSufficientEvidence: false,
                chunks: [],
            }),
        });

        const events: AnswerSseEvent[] = [];
        for await (const event of streamConversationAnswer(
            {
                workspaceId: WORKSPACE_A,
                conversationId: CONVERSATION_ID,
                question: 'What is the CEO favorite color?',
            },
            deps,
        )) {
            events.push(event);
        }

        expect(events).toEqual([
            {
                event: 'answer.refused',
                data: {
                    code: 'INSUFFICIENT_EVIDENCE',
                    message:
                        'I could not find enough evidence in this workspace.',
                },
            },
        ]);
        expect(deps.saveQuestionAndAnswer).toHaveBeenCalledWith(
            expect.objectContaining({
                citations: [],
                model: null,
            }),
        );
    });
});

describe('Conversations API routes', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('POST /api/v1/conversations creates a conversation for a member', async () => {
        const app = makeTestApp();
        const res = await request(app)
            .post('/api/v1/conversations')
            .set('Authorization', 'Bearer member-token')
            .send({ title: 'Leave policy' });

        expect(res.status).toBe(201);
        expect(res.body.conversationId).toBe(CONVERSATION_ID);
        expect(res.body.title).toBe('Leave policy');
    });

    it('POST /api/v1/conversations returns 404 when resuming a missing conversation', async () => {
        const deps = makeServiceDeps({
            findConversationInWorkspace: vi.fn().mockResolvedValue(null),
        });
        const app = makeTestApp({ serviceDeps: deps });

        const res = await request(app)
            .post('/api/v1/conversations')
            .set('Authorization', 'Bearer member-token')
            .send({ conversationId: CONVERSATION_ID });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    });

    it('GET /api/v1/conversations/:conversationId/messages returns saved messages', async () => {
        const deps = makeServiceDeps({
            listConversationMessages: vi.fn().mockResolvedValue([
                {
                    id: MESSAGE_ID,
                    role: 'assistant',
                    content: '20 days [S1].',
                    model: 'gpt-4o-mini',
                    latencyMs: 320,
                    createdAt: new Date('2026-12-13T00:00:00Z'),
                    citations: [
                        {
                            chunkId: CHUNK_ID,
                            documentId: DOC_ID,
                            documentName: 'handbook.pdf',
                            pageNumber: 3,
                            sectionTitle: null,
                            rank: 1,
                            excerpt: 'Employees receive 20 days...',
                        },
                    ],
                },
            ]),
        });
        const app = makeTestApp({ serviceDeps: deps });

        const res = await request(app)
            .get(`/api/v1/conversations/${CONVERSATION_ID}/messages`)
            .set('Authorization', 'Bearer member-token');

        expect(res.status).toBe(200);
        expect(res.body.conversationId).toBe(CONVERSATION_ID);
        expect(res.body.messages).toHaveLength(1);
        expect(res.body.messages[0].citations[0].documentName).toBe('handbook.pdf');
    });

    it('POST /api/v1/conversations/:conversationId/answers streams SSE events', async () => {
        const app = makeTestApp();

        const res = await request(app)
            .post(`/api/v1/conversations/${CONVERSATION_ID}/answers`)
            .set('Authorization', 'Bearer member-token')
            .send({ question: 'How many leave days?' });

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toContain('text/event-stream');
        expect(res.text).toContain('event: answer.delta');
        expect(res.text).toContain('event: citation');
        expect(res.text).toContain('event: answer.completed');
    });

    it('POST /api/v1/conversations/:conversationId/answers enforces rate limit', async () => {
        const app = makeTestApp({ rateLimitCount: 3 });

        const res = await request(app)
            .post(`/api/v1/conversations/${CONVERSATION_ID}/answers`)
            .set('Authorization', 'Bearer member-token')
            .send({ question: 'How many leave days?' });

        expect(res.status).toBe(429);
        expect(res.body.error.code).toBe('RATE_LIMITED');
    });

    it('POST /api/v1/conversations/:conversationId/answers rejects empty questions', async () => {
        const app = makeTestApp();

        const res = await request(app)
            .post(`/api/v1/conversations/${CONVERSATION_ID}/answers`)
            .set('Authorization', 'Bearer member-token')
            .send({ question: '   ' });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('only emits and saves citations referenced in the answer', async () => {
        const provider: AnswerProvider = {
            async *streamAnswer() {
                yield { type: 'delta', text: 'Only [S2] is relevant.' };
                yield {
                    type: 'done',
                    model: 'gemini-3.5-flash-lite',
                    inputTokens: 50,
                    outputTokens: 10,
                };
            },
        };
        const deps = makeServiceDeps({
            getAnswerProvider: () => provider,
            retrieve: vi.fn().mockResolvedValue({
                hasSufficientEvidence: true,
                chunks: [
                    {
                        chunkId: 'chunk-1',
                        documentId: DOC_ID,
                        documentName: 'doc1.md',
                        chunkIndex: 0,
                        content: 'Unused chunk 1',
                        pageNumber: null,
                        sectionTitle: 'Intro',
                        vectorScore: 0.8,
                        ftsScore: 0,
                        score: 0.01,
                    },
                    {
                        chunkId: 'chunk-2',
                        documentId: DOC_ID,
                        documentName: 'doc2.md',
                        chunkIndex: 1,
                        content: 'Referenced chunk 2',
                        pageNumber: null,
                        sectionTitle: 'Details',
                        vectorScore: 0.78,
                        ftsScore: 0,
                        score: 0.009,
                    },
                ],
            }),
        });

        const events: AnswerSseEvent[] = [];
        for await (const event of streamConversationAnswer(
            {
                workspaceId: WORKSPACE_A,
                conversationId: CONVERSATION_ID,
                question: 'Which chunk matters?',
            },
            deps,
        )) {
            events.push(event);
        }

        const citationEvents = events.filter((e) => e.event === 'citation');
        expect(citationEvents).toHaveLength(1);
        expect(citationEvents[0]?.data).toMatchObject({ documentName: 'doc2.md' });
        expect(deps.saveQuestionAndAnswer).toHaveBeenCalledWith(
            expect.objectContaining({
                citations: [
                    expect.objectContaining({ chunkId: 'chunk-2', rank: 1 }),
                ],
            }),
        );
    });

    it('emits zero citations when the answer references no sources', async () => {
        const provider: AnswerProvider = {
            async *streamAnswer() {
                yield {
                    type: 'delta',
                    text: 'Based on the provided documents, there is no mention of your name.',
                };
                yield {
                    type: 'done',
                    model: 'gemini-3.5-flash-lite',
                    inputTokens: 50,
                    outputTokens: 15,
                };
            },
        };
        const deps = makeServiceDeps({
            getAnswerProvider: () => provider,
        });

        const events: AnswerSseEvent[] = [];
        for await (const event of streamConversationAnswer(
            {
                workspaceId: WORKSPACE_A,
                conversationId: CONVERSATION_ID,
                question: 'whats my name',
            },
            deps,
        )) {
            events.push(event);
        }

        expect(events.filter((e) => e.event === 'citation')).toHaveLength(0);
        expect(deps.saveQuestionAndAnswer).toHaveBeenCalledWith(
            expect.objectContaining({
                citations: [],
            }),
        );
    });
});
