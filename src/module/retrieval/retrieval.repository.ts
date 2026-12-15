import { sql } from 'drizzle-orm';
import { db } from '../../db/index.js';
import type {
    FtsSearchCandidate,
    VectorSearchCandidate,
} from './retrieval.types.js';

function toVectorLiteral(embedding: number[]): string {
    if (embedding.length === 0) {
        throw new Error('Query embedding must not be empty');
    }

    const formatted = embedding.map((value) => {
        if (!Number.isFinite(value)) {
            throw new Error('Query embedding contains non-finite value');
        }
        return value.toString();
    });

    return `[${formatted.join(',')}]`;
}

interface RawVectorRow {
    chunk_id: string;
    document_id: string;
    document_name: string;
    chunk_index: number;
    content: string;
    page_number: number | null;
    section_title: string | null;
    vector_score: number | string;
}

interface RawFtsRow {
    chunk_id: string;
    document_id: string;
    document_name: string;
    chunk_index: number;
    content: string;
    page_number: number | null;
    section_title: string | null;
    fts_score: number | string;
}

export async function searchVectorChunks(
    workspaceId: string,
    queryEmbedding: number[],
    limit: number,
): Promise<VectorSearchCandidate[]> {
    const vectorLiteral = toVectorLiteral(queryEmbedding);

    const result = await db.execute(sql`
        SELECT
            dc.id AS chunk_id,
            dc.document_id AS document_id,
            d.original_filename AS document_name,
            dc.chunk_index AS chunk_index,
            dc.content AS content,
            dc.page_number AS page_number,
            dc.section_title AS section_title,
            1 - (dc.embedding <=> ${vectorLiteral}::vector) AS vector_score
        FROM document_chunks dc
        INNER JOIN documents d ON d.id = dc.document_id
        WHERE dc.workspace_id = ${workspaceId}
          AND d.workspace_id = ${workspaceId}
          AND d.status = 'ready'
        ORDER BY dc.embedding <=> ${vectorLiteral}::vector ASC
        LIMIT ${limit}
    `);

    const rows = result.rows as unknown as RawVectorRow[];
    return rows.map((row) => ({
        chunkId: row.chunk_id,
        documentId: row.document_id,
        documentName: row.document_name,
        chunkIndex: Number(row.chunk_index),
        content: row.content,
        pageNumber: row.page_number === null ? null : Number(row.page_number),
        sectionTitle: row.section_title,
        vectorScore: Number(row.vector_score),
    }));
}

export async function searchFtsChunks(
    workspaceId: string,
    queryText: string,
    limit: number,
): Promise<FtsSearchCandidate[]> {
    const trimmed = queryText.trim();
    if (!trimmed) {
        return [];
    }

    const result = await db.execute(sql`
        SELECT
            dc.id AS chunk_id,
            dc.document_id AS document_id,
            d.original_filename AS document_name,
            dc.chunk_index AS chunk_index,
            dc.content AS content,
            dc.page_number AS page_number,
            dc.section_title AS section_title,
            ts_rank_cd(dc.fts_vector, plainto_tsquery('english', ${trimmed})) AS fts_score
        FROM document_chunks dc
        INNER JOIN documents d ON d.id = dc.document_id
        WHERE dc.workspace_id = ${workspaceId}
          AND d.workspace_id = ${workspaceId}
          AND d.status = 'ready'
          AND dc.fts_vector @@ plainto_tsquery('english', ${trimmed})
        ORDER BY fts_score DESC
        LIMIT ${limit}
    `);

    const rows = result.rows as unknown as RawFtsRow[];
    return rows.map((row) => ({
        chunkId: row.chunk_id,
        documentId: row.document_id,
        documentName: row.document_name,
        chunkIndex: Number(row.chunk_index),
        content: row.content,
        pageNumber: row.page_number === null ? null : Number(row.page_number),
        sectionTitle: row.section_title,
        ftsScore: Number(row.fts_score),
    }));
}
