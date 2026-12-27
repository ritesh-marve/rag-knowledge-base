import { inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { outboxEvents, type OutboxDocumentPayload } from '../db/schema.js';

export interface ClaimedOutboxEvent {
    id: string;
    eventType: string;
    dedupeKey: string;
    payload: OutboxDocumentPayload;
    attempts: number;
}

interface RawOutboxRow {
    id: string;
    event_type: string;
    dedupe_key: string;
    payload: OutboxDocumentPayload;
    attempts: number;
}

const DEFAULT_LEASE_SECONDS = 30;
const DEFAULT_MAX_ATTEMPTS = 10;

export async function claimPendingOutboxEvents(
    limit = 20,
    leaseSeconds = DEFAULT_LEASE_SECONDS,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
): Promise<ClaimedOutboxEvent[]> {
    const result = await db.execute(sql`
        WITH candidate AS (
            SELECT id
            FROM outbox_events
            WHERE published_at IS NULL
              AND available_at <= now()
              AND (locked_until IS NULL OR locked_until < now())
              AND attempts < ${maxAttempts}
            ORDER BY available_at ASC, created_at ASC
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
        )
        UPDATE outbox_events oe
        SET locked_until = now() + (${leaseSeconds} * interval '1 second')
        FROM candidate
        WHERE oe.id = candidate.id
        RETURNING
            oe.id,
            oe.event_type,
            oe.dedupe_key,
            oe.payload,
            oe.attempts
    `);

    const rows = result.rows as unknown as RawOutboxRow[];
    return rows.map((row) => ({
        id: row.id,
        eventType: row.event_type,
        dedupeKey: row.dedupe_key,
        payload: row.payload,
        attempts: Number(row.attempts),
    }));
}

export async function markOutboxEventsPublished(ids: string[]): Promise<void> {
    if (ids.length === 0) {
        return;
    }

    await db
        .update(outboxEvents)
        .set({
            publishedAt: new Date(),
            lockedUntil: null,
            lastError: null,
        })
        .where(inArray(outboxEvents.id, ids));
}

export async function markOutboxEventFailed(
    id: string,
    nextAttempt: number,
    errorMessage: string,
): Promise<void> {
    const backoffSeconds = Math.min(300, 2 ** Math.min(nextAttempt, 8));
    await db.execute(sql`
        UPDATE outbox_events
        SET attempts = ${nextAttempt},
            available_at = now() + (${backoffSeconds} * interval '1 second'),
            locked_until = NULL,
            last_error = ${errorMessage.slice(0, 1000)}
        WHERE id = ${id}
    `);
}

export async function prunePublishedOutboxEvents(
    retentionDays = 7,
): Promise<void> {
    await db.execute(sql`
        DELETE FROM outbox_events
        WHERE published_at IS NOT NULL
          AND published_at < now() - (${retentionDays} * interval '1 day')
    `);
}
