import { db } from '../../db/index.js';
import { documents } from '../../db/schema.js';
import { and, count, eq, ne } from 'drizzle-orm';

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