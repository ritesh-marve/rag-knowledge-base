import {
    index,
    integer,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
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