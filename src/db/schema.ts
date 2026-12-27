import { type SQL, sql } from 'drizzle-orm';
import {
    customType,
    index,
    integer,
    jsonb,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
    vector,
} from 'drizzle-orm/pg-core';


export const workspaceRoleEnum = pgEnum('workspace_role', ['owner', 'member']);

export const documentStatusEnum = pgEnum('document_status', [
    'pending_upload',
    'queued',
    'processing',
    'ready',
    'failed',
    'deleting',
]);

export const workspaces = pgTable('workspaces', {
    id: uuid('id').defaultRandom().primaryKey(),
    clerkOrgId: text('clerk_org_id').notNull().unique(),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workspaceMembers = pgTable(
    'workspace_members',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        workspaceId: uuid('workspace_id')
            .notNull()
            .references(() => workspaces.id, { onDelete: 'cascade' }),
        clerkUserId: text('clerk_user_id').notNull(),
        role: workspaceRoleEnum('role').notNull(),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        uniqueIndex('workspace_members_workspace_user_idx').on(
            table.workspaceId,
            table.clerkUserId,
        ),
        index('workspace_members_workspace_id_idx').on(table.workspaceId),
    ],
);

export const documents = pgTable(
    'documents',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        workspaceId: uuid('workspace_id')
            .notNull()
            .references(() => workspaces.id, { onDelete: 'cascade' }),
        originalFilename: text('original_filename').notNull(),
        contentType: text('content_type').notNull(),
        sizeBytes: integer('size_bytes').notNull(),
        storageKey: text('storage_key').notNull(),
        status: documentStatusEnum('status').default('pending_upload').notNull(),
        errorCode: text('error_code'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        uniqueIndex('documents_workspace_storage_key_idx').on(
            table.workspaceId,
            table.storageKey,
        ),
        index('documents_workspace_id_idx').on(table.workspaceId),
        index('documents_workspace_status_idx').on(table.workspaceId, table.status),
    ],
);

const tsvector = customType<{ data: string }>({
    dataType() {
        return 'tsvector';
    },
});

export const ingestionRunStatusEnum = pgEnum('ingestion_run_status', [
    'started',
    'succeeded',
    'failed',
]);

export const documentChunks = pgTable(
    'document_chunks',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        workspaceId: uuid('workspace_id')
            .notNull()
            .references(() => workspaces.id, { onDelete: 'cascade' }),
        documentId: uuid('document_id')
            .notNull()
            .references(() => documents.id, { onDelete: 'cascade' }),
        chunkIndex: integer('chunk_index').notNull(),
        content: text('content').notNull(),
        pageNumber: integer('page_number'),
        sectionTitle: text('section_title'),
        embedding: vector('embedding', { dimensions: 1536 }).notNull(),
        ftsVector: tsvector('fts_vector')
            .generatedAlwaysAs(
                (): SQL => sql`to_tsvector('english', ${documentChunks.content})`,
            )
            .notNull(),
        createdAt: timestamp('created_at', { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        uniqueIndex('document_chunks_doc_chunk_idx').on(
            table.documentId,
            table.chunkIndex,
        ),
        index('document_chunks_workspace_id_idx').on(table.workspaceId),
        index('document_chunks_embedding_idx').using(
            'hnsw',
            table.embedding.op('vector_cosine_ops'),
        ),
        index('document_chunks_fts_idx').using('gin', table.ftsVector),
    ],
);

export const ingestionRuns = pgTable(
    'ingestion_runs',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        documentId: uuid('document_id')
            .notNull()
            .references(() => documents.id, { onDelete: 'cascade' }),
        jobId: text('job_id').notNull(),
        status: ingestionRunStatusEnum('status').default('started').notNull(),
        attempt: integer('attempt').notNull(),
        startedAt: timestamp('started_at', { withTimezone: true })
            .defaultNow()
            .notNull(),
        finishedAt: timestamp('finished_at', { withTimezone: true }),
        failureReason: text('failure_reason'),
    },
    (table) => [
        index('ingestion_runs_document_id_idx').on(table.documentId),
    ],
);


export const messageRoleEnum = pgEnum('message_role', ['user', 'assistant', 'system']);

export const conversations = pgTable(
    'conversations',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        workspaceId: uuid('workspace_id')
            .notNull()
            .references(() => workspaces.id, { onDelete: 'cascade' }),
        createdBy: text('created_by').notNull(),
        title: text('title'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        index('conversations_workspace_id_idx').on(table.workspaceId),
    ],
);

export const messages = pgTable(
    'messages',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        workspaceId: uuid('workspace_id')
            .notNull()
            .references(() => workspaces.id, { onDelete: 'cascade' }),
        conversationId: uuid('conversation_id')
            .notNull()
            .references(() => conversations.id, { onDelete: 'cascade' }),
        role: messageRoleEnum('role').notNull(),
        content: text('content').notNull(),
        model: text('model'),
        latencyMs: integer('latency_ms'),
        inputTokens: integer('input_tokens'),
        outputTokens: integer('output_tokens'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        index('messages_workspace_id_idx').on(table.workspaceId),
        index('messages_conversation_id_idx').on(table.conversationId),
    ],
);

export const messageCitations = pgTable(
    'message_citations',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        workspaceId: uuid('workspace_id')
            .notNull()
            .references(() => workspaces.id, { onDelete: 'cascade' }),
        messageId: uuid('message_id')
            .notNull()
            .references(() => messages.id, { onDelete: 'cascade' }),
        chunkId: uuid('chunk_id')
            .notNull()
            .references(() => documentChunks.id, { onDelete: 'cascade' }),
        rank: integer('rank').notNull(),
        excerpt: text('excerpt').notNull(),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        uniqueIndex('message_citations_message_rank_idx').on(
            table.messageId,
            table.rank,
        ),
        index('message_citations_workspace_id_idx').on(table.workspaceId),
        index('message_citations_message_id_idx').on(table.messageId),
        index('message_citations_chunk_id_idx').on(table.chunkId),
    ],
);

export interface OutboxDocumentPayload {
    documentId: string;
    workspaceId: string;
}

export const outboxEvents = pgTable(
    'outbox_events',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        eventType: text('event_type').notNull(),
        dedupeKey: text('dedupe_key').notNull(),
        payload: jsonb('payload').$type<OutboxDocumentPayload>().notNull(),
        attempts: integer('attempts').default(0).notNull(),
        availableAt: timestamp('available_at', { withTimezone: true })
            .defaultNow()
            .notNull(),
        lockedUntil: timestamp('locked_until', { withTimezone: true }),
        publishedAt: timestamp('published_at', { withTimezone: true }),
        lastError: text('last_error'),
        createdAt: timestamp('created_at', { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        index('outbox_events_unpublished_idx')
            .on(table.availableAt)
            .where(sql`${table.publishedAt} IS NULL`),
    ],
);