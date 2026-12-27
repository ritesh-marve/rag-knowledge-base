import { db } from '../../db/index.js';
import { documentChunks, documents, ingestionRuns, outboxEvents } from '../../db/schema.js';
import { and, count, eq, ne, desc } from 'drizzle-orm';

export async function countActiveDocuments(
    workspaceId: string,
): Promise<number> {
    const [result] = await db
        .select({ total: count() })
        .from(documents)
        .where(
            and(
                eq(documents.workspaceId, workspaceId),
                ne(documents.status, 'deleting'),
            ),
        );

    return result?.total ?? 0;
}


export interface InsertDocumentInput {
    workspaceId: string;
    filename: string;
    contentType: string;
    sizeBytes: number;
    storageKey: string;
}

export async function insertDocument(input: InsertDocumentInput) {
    const [document] = await db
        .insert(documents)
        .values({
            workspaceId: input.workspaceId,
            originalFilename: input.filename,
            contentType: input.contentType,
            sizeBytes: input.sizeBytes,
            storageKey: input.storageKey,
            status: 'pending_upload',
        })
        .returning({
            id: documents.id,
            status: documents.status,
        });

    if (!document) {
        throw new Error('Failed to create document');
    }

    return document;
}

export async function findDocumentInWorkspace(
    documentId: string,
    workspaceId: string,
) {
    const [document] = await db
        .select()
        .from(documents)
        .where(
            and(
                eq(documents.id, documentId),
                eq(documents.workspaceId, workspaceId),
            ),
        )
        .limit(1);

    return document ?? null;
}


export async function markDocumentQueued(
    documentId: string,
    workspaceId: string,
) {
    return db.transaction(async (tx) => {
        const [document] = await tx
            .update(documents)
            .set({
                status: 'queued',
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(documents.id, documentId),
                    eq(documents.workspaceId, workspaceId),
                    eq(documents.status, 'pending_upload'),
                ),
            )
            .returning({
                id: documents.id,
                status: documents.status,
            });

        if (!document) {
            return null;
        }

        await tx.insert(outboxEvents).values({
            eventType: 'document.ingest',
            dedupeKey: `ingest-${document.id}`,
            payload: {
                documentId: document.id,
                workspaceId,
            },
        });

        return document;
    });
}

const safeDocumentColumns = {
    id: documents.id,
    originalFilename: documents.originalFilename,
    contentType: documents.contentType,
    sizeBytes: documents.sizeBytes,
    status: documents.status,
    errorCode: documents.errorCode,
    createdAt: documents.createdAt,
    updatedAt: documents.updatedAt,
};

export async function listWorkspaceDocuments(workspaceId: string) {
    return db
        .select(safeDocumentColumns)
        .from(documents)
        .where(
            and(
                eq(documents.workspaceId, workspaceId),
                ne(documents.status, 'deleting'),
            ),
        )
        .orderBy(desc(documents.createdAt));
}

export async function findSafeDocumentInWorkspace(
    documentId: string,
    workspaceId: string,
) {
    const [document] = await db
        .select(safeDocumentColumns)
        .from(documents)
        .where(
            and(
                eq(documents.id, documentId),
                eq(documents.workspaceId, workspaceId),
                ne(documents.status, 'deleting'),
            ),
        )
        .limit(1);

    return document ?? null;
}

export async function markDocumentDeleting(
    documentId: string,
    workspaceId: string,
) {
    return db.transaction(async (tx) => {
        const [document] = await tx
            .update(documents)
            .set({
                status: 'deleting',
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(documents.id, documentId),
                    eq(documents.workspaceId, workspaceId),
                    ne(documents.status, 'deleting'),
                ),
            )
            .returning({
                id: documents.id,
                status: documents.status,
            });

        if (!document) {
            return null;
        }

        await tx.insert(outboxEvents).values({
            eventType: 'document.delete',
            dedupeKey: `delete-${document.id}`,
            payload: {
                documentId: document.id,
                workspaceId,
            },
        });

        return document;
    });
}


export async function findDocumentForDeletion(
    documentId: string,
    workspaceId: string,
) {
    const [document] = await db
        .select({
            id: documents.id,
            workspaceId: documents.workspaceId,
            storageKey: documents.storageKey,
            status: documents.status,
        })
        .from(documents)
        .where(
            and(
                eq(documents.id, documentId),
                eq(documents.workspaceId, workspaceId),
                eq(documents.status, 'deleting'),
            ),
        )
        .limit(1);

    return document ?? null;
}

export async function deleteDocumentRecord(
    documentId: string,
    workspaceId: string,
) {
    const [document] = await db
        .delete(documents)
        .where(
            and(
                eq(documents.id, documentId),
                eq(documents.workspaceId, workspaceId),
                eq(documents.status, 'deleting'),
            ),
        )
        .returning({ id: documents.id });

    return document ?? null;
}

export async function claimDocumentForProcessing(
    documentId: string,
    workspaceId: string,
) {
    const [document] = await db
        .update(documents)
        .set({
            status: 'processing',
            errorCode: null,
            updatedAt: new Date(),
        })
        .where(
            and(
                eq(documents.id, documentId),
                eq(documents.workspaceId, workspaceId),
                eq(documents.status, 'queued'),
            ),
        )
        .returning({
            id: documents.id,
            workspaceId: documents.workspaceId,
            originalFilename: documents.originalFilename,
            contentType: documents.contentType,
            sizeBytes: documents.sizeBytes,
            storageKey: documents.storageKey,
            status: documents.status,
        });

    return document ?? null;
}

export async function resetDocumentToQueued(
    documentId: string,
    workspaceId: string,
) {
    const [document] = await db
        .update(documents)
        .set({
            status: 'queued',
            errorCode: null,
            updatedAt: new Date(),
        })
        .where(
            and(
                eq(documents.id, documentId),
                eq(documents.workspaceId, workspaceId),
                eq(documents.status, 'processing'),
            ),
        )
        .returning({ id: documents.id });

    return document ?? null;
}

export async function markDocumentFailed(
    documentId: string,
    workspaceId: string,
    errorCode = 'INGESTION_FAILED',
) {
    const [document] = await db
        .update(documents)
        .set({
            status: 'failed',
            errorCode,
            updatedAt: new Date(),
        })
        .where(
            and(
                eq(documents.id, documentId),
                eq(documents.workspaceId, workspaceId),
                eq(documents.status, 'processing'),
            ),
        )
        .returning({ id: documents.id });

    return document ?? null;
}






export interface ChunkWithEmbedding {
    chunkIndex: number;
    content: string;
    pageNumber: number | null;
    sectionTitle: string | null;
    embedding: number[];
}

export async function saveDocumentChunksAndMarkReady(input: {
    documentId: string;
    workspaceId: string;
    chunks: ChunkWithEmbedding[];
}): Promise<boolean> {
    return db.transaction(async (tx) => {
        await tx
            .delete(documentChunks)
            .where(
                and(
                    eq(documentChunks.documentId, input.documentId),
                    eq(documentChunks.workspaceId, input.workspaceId),
                ),
            );

        if (input.chunks.length > 0) {
            const batchSize = 100;
            for (let i = 0; i < input.chunks.length; i += batchSize) {
                const batch = input.chunks.slice(i, i + batchSize);
                await tx.insert(documentChunks).values(
                    batch.map((chunk) => ({
                        workspaceId: input.workspaceId,
                        documentId: input.documentId,
                        chunkIndex: chunk.chunkIndex,
                        content: chunk.content,
                        pageNumber: chunk.pageNumber,
                        sectionTitle: chunk.sectionTitle,
                        embedding: chunk.embedding,
                    })),
                );
            }
        }

        const [updated] = await tx
            .update(documents)
            .set({
                status: 'ready',
                errorCode: null,
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(documents.id, input.documentId),
                    eq(documents.workspaceId, input.workspaceId),
                    eq(documents.status, 'processing'),
                ),
            )
            .returning({ id: documents.id });

        return Boolean(updated);
    });
}

export interface CreateIngestionRunInput {
    documentId: string;
    jobId: string;
    attempt: number;
}

export async function createIngestionRun(input: CreateIngestionRunInput) {
    const [run] = await db
        .insert(ingestionRuns)
        .values({
            documentId: input.documentId,
            jobId: input.jobId,
            attempt: input.attempt,
            status: 'started',
        })
        .returning({ id: ingestionRuns.id });

    return run ?? null;
}

export interface FinishIngestionRunInput {
    runId: string;
    status: 'succeeded' | 'failed';
    failureReason?: string;
}

export async function finishIngestionRun(input: FinishIngestionRunInput) {
    const [run] = await db
        .update(ingestionRuns)
        .set({
            status: input.status,
            finishedAt: new Date(),
            failureReason: input.failureReason ?? null,
        })
        .where(eq(ingestionRuns.id, input.runId))
        .returning({ id: ingestionRuns.id });

    return run ?? null;
}