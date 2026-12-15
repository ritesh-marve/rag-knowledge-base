import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.js';
import {
    conversations,
    documentChunks,
    documents,
    messageCitations,
    messages,
} from '../../db/schema.js';

export interface ConversationRecord {
    id: string;
    workspaceId: string;
    createdBy: string;
    title: string | null;
    createdAt: Date;
}

export interface CitationInput {
    chunkId: string;
    rank: number;
    excerpt: string;
}

export interface MessageCitationView {
    chunkId: string;
    documentId: string;
    documentName: string;
    pageNumber: number | null;
    sectionTitle: string | null;
    rank: number;
    excerpt: string;
}

export interface ConversationMessageView {
    id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    model: string | null;
    latencyMs: number | null;
    createdAt: Date;
    citations: MessageCitationView[];
}

export async function createConversation(input: {
    workspaceId: string;
    createdBy: string;
    title?: string | null;
}): Promise<ConversationRecord> {
    const [created] = await db
        .insert(conversations)
        .values({
            workspaceId: input.workspaceId,
            createdBy: input.createdBy,
            title: input.title ?? null,
        })
        .returning();

    if (!created) {
        throw new Error('Failed to create conversation');
    }

    return created;
}

export async function findConversationInWorkspace(
    conversationId: string,
    workspaceId: string,
): Promise<ConversationRecord | null> {
    const [conversation] = await db
        .select()
        .from(conversations)
        .where(
            and(
                eq(conversations.id, conversationId),
                eq(conversations.workspaceId, workspaceId),
            ),
        )
        .limit(1);

    return conversation ?? null;
}

export async function listRecentHistory(
    conversationId: string,
    workspaceId: string,
    limit = 6,
): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
    const rows = await db
        .select({
            role: messages.role,
            content: messages.content,
        })
        .from(messages)
        .where(
            and(
                eq(messages.conversationId, conversationId),
                eq(messages.workspaceId, workspaceId),
            ),
        )
        .orderBy(desc(messages.createdAt))
        .limit(limit);

    return rows
        .reverse()
        .filter(
            (row): row is { role: 'user' | 'assistant'; content: string } =>
                row.role === 'user' || row.role === 'assistant',
        );
}

export async function listConversationMessages(
    conversationId: string,
    workspaceId: string,
): Promise<ConversationMessageView[]> {
    const messageRows = await db
        .select()
        .from(messages)
        .where(
            and(
                eq(messages.conversationId, conversationId),
                eq(messages.workspaceId, workspaceId),
            ),
        )
        .orderBy(asc(messages.createdAt));

    if (messageRows.length === 0) {
        return [];
    }

    const citationRows = await db
        .select({
            messageId: messageCitations.messageId,
            chunkId: messageCitations.chunkId,
            rank: messageCitations.rank,
            excerpt: messageCitations.excerpt,
            documentId: documentChunks.documentId,
            pageNumber: documentChunks.pageNumber,
            sectionTitle: documentChunks.sectionTitle,
            documentName: documents.originalFilename,
        })
        .from(messageCitations)
        .innerJoin(
            documentChunks,
            eq(documentChunks.id, messageCitations.chunkId),
        )
        .innerJoin(documents, eq(documents.id, documentChunks.documentId))
        .where(
            and(
                eq(messageCitations.workspaceId, workspaceId),
                inArray(
                    messageCitations.messageId,
                    messageRows.map((msg) => msg.id),
                ),
            ),
        )
        .orderBy(asc(messageCitations.rank));

    const citationsByMessage = new Map<string, MessageCitationView[]>();
    for (const row of citationRows) {
        const list = citationsByMessage.get(row.messageId) ?? [];
        list.push({
            chunkId: row.chunkId,
            documentId: row.documentId,
            documentName: row.documentName,
            pageNumber: row.pageNumber,
            sectionTitle: row.sectionTitle,
            rank: row.rank,
            excerpt: row.excerpt,
        });
        citationsByMessage.set(row.messageId, list);
    }

    return messageRows.map((msg) => ({
        id: msg.id,
        role: msg.role,
        content: msg.content,
        model: msg.model,
        latencyMs: msg.latencyMs,
        createdAt: msg.createdAt,
        citations: citationsByMessage.get(msg.id) ?? [],
    }));
}

export async function saveQuestionAndAnswer(input: {
    workspaceId: string;
    conversationId: string;
    question: string;
    answer: string;
    model: string | null;
    latencyMs: number;
    inputTokens: number | null;
    outputTokens: number | null;
    citations: CitationInput[];
}): Promise<{ assistantMessageId: string }> {
    return db.transaction(async (tx) => {
        await tx.insert(messages).values({
            workspaceId: input.workspaceId,
            conversationId: input.conversationId,
            role: 'user',
            content: input.question,
        });

        const [assistantMessage] = await tx
            .insert(messages)
            .values({
                workspaceId: input.workspaceId,
                conversationId: input.conversationId,
                role: 'assistant',
                content: input.answer,
                model: input.model,
                latencyMs: input.latencyMs,
                inputTokens: input.inputTokens,
                outputTokens: input.outputTokens,
            })
            .returning({ id: messages.id });

        if (!assistantMessage) {
            throw new Error('Failed to save assistant message');
        }

        if (input.citations.length > 0) {
            await tx.insert(messageCitations).values(
                input.citations.map((citation) => ({
                    workspaceId: input.workspaceId,
                    messageId: assistantMessage.id,
                    chunkId: citation.chunkId,
                    rank: citation.rank,
                    excerpt: citation.excerpt,
                })),
            );
        }

        return { assistantMessageId: assistantMessage.id };
    });
}
