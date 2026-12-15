import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../shared/error.js';
import {
    createOrResumeConversation,
    getConversationMessages,
    streamConversationAnswer,
} from '../../module/conversations/conversation.service.js';
import { getAuthContext, requireRole } from '../middleware/auth.js';
import {
    createAnswerRateLimiter,
    type RateLimitOptions,
} from '../middleware/rate-limit.js';

const createConversationSchema = z.object({
    conversationId: z.string().uuid().optional(),
    title: z.string().trim().min(1).max(200).optional(),
});

const askQuestionSchema = z.object({
    question: z.string().trim().min(1).max(2000),
});

function parseConversationId(rawId: unknown): string {
    const result = z.string().uuid().safeParse(rawId);
    if (!result.success) {
        throw new AppError(
            400,
            'VALIDATION_ERROR',
            'A valid conversation ID is required',
        );
    }
    return result.data;
}

export interface ConversationsRouterDeps {
    createOrResumeConversation?: typeof createOrResumeConversation;
    getConversationMessages?: typeof getConversationMessages;
    streamConversationAnswer?: typeof streamConversationAnswer;
    rateLimit?: RateLimitOptions;
}

export function createConversationsRouter(
    deps: ConversationsRouterDeps = {},
): Router {
    const router = Router();

    const createOrResume =
        deps.createOrResumeConversation ?? createOrResumeConversation;
    const listMessages =
        deps.getConversationMessages ?? getConversationMessages;
    const streamAnswer =
        deps.streamConversationAnswer ?? streamConversationAnswer;
    const answerRateLimiter = createAnswerRateLimiter(deps.rateLimit);

    router.post(
        '/api/v1/conversations',
        requireRole('member'),
        async (req, res, next) => {
            try {
                const validation = createConversationSchema.safeParse(
                    req.body ?? {},
                );
                if (!validation.success) {
                    return res.status(400).json({
                        error: {
                            code: 'VALIDATION_ERROR',
                            message:
                                validation.error.issues[0]?.message ??
                                'Invalid request body',
                            requestId: req.id,
                        },
                    });
                }

                const { workspaceId, clerkUserId } = getAuthContext(req);
                const conversation = await createOrResume({
                    workspaceId,
                    clerkUserId,
                    conversationId: validation.data.conversationId,
                    title: validation.data.title,
                });

                const status = validation.data.conversationId ? 200 : 201;
                return res.status(status).json({
                    conversationId: conversation.id,
                    title: conversation.title,
                    createdAt: conversation.createdAt,
                });
            } catch (error) {
                next(error);
            }
        },
    );

    router.get(
        '/api/v1/conversations/:conversationId/messages',
        requireRole('member'),
        async (req, res, next) => {
            try {
                const conversationId = parseConversationId(
                    req.params.conversationId,
                );
                const { workspaceId } = getAuthContext(req);

                const messages = await listMessages({
                    workspaceId,
                    conversationId,
                });

                return res.status(200).json({
                    conversationId,
                    messages,
                });
            } catch (error) {
                next(error);
            }
        },
    );

    router.post(
        '/api/v1/conversations/:conversationId/answers',
        requireRole('member'),
        answerRateLimiter,
        async (req, res, next) => {
            const abortController = new AbortController();
            const onClose = () => {
                abortController.abort();
            };
            req.on('close', onClose);

            try {
                const conversationId = parseConversationId(
                    req.params.conversationId,
                );
                const validation = askQuestionSchema.safeParse(req.body);
                if (!validation.success) {
                    return res.status(400).json({
                        error: {
                            code: 'VALIDATION_ERROR',
                            message:
                                validation.error.issues[0]?.message ??
                                'Invalid request body',
                            requestId: req.id,
                        },
                    });
                }

                const { workspaceId } = getAuthContext(req);
                let sseStarted = false;

                for await (const item of streamAnswer({
                    workspaceId,
                    conversationId,
                    question: validation.data.question,
                    signal: abortController.signal,
                })) {
                    if (!sseStarted) {
                        sseStarted = true;
                        res.status(200);
                        res.setHeader('Content-Type', 'text/event-stream');
                        res.setHeader('Cache-Control', 'no-cache, no-transform');
                        res.setHeader('Connection', 'keep-alive');
                        res.flushHeaders();
                    }

                    res.write(
                        `event: ${item.event}\ndata: ${JSON.stringify(item.data)}\n\n`,
                    );
                }

                if (sseStarted) {
                    res.end();
                } else {
                    res.status(204).end();
                }
            } catch (error) {
                if (!res.headersSent) {
                    next(error);
                    return;
                }

                req.log.error({ err: error }, 'SSE answer stream failed');
                res.write(
                    `event: error\ndata: ${JSON.stringify({ code: 'INTERNAL_ERROR', message: 'Failed to stream answer' })}\n\n`,
                );
                res.end();
            } finally {
                req.off('close', onClose);
            }
        },
    );

    return router;
}
