import { documentDeletionQueue } from '../queue/documentDeletion.queue.js';
import { documentIngestionQueue } from '../queue/documentIngestion.queue.js';
import { logger } from '../shared/logger.js';
import {
    type ClaimedOutboxEvent,
    claimPendingOutboxEvents,
    markOutboxEventFailed,
    markOutboxEventsPublished,
    prunePublishedOutboxEvents,
} from './outbox.repository.js';

export interface OutboxRelayDeps {
    claimEvents?: (limit?: number) => Promise<ClaimedOutboxEvent[]>;
    markPublished?: (ids: string[]) => Promise<void>;
    markFailed?: (id: string, nextAttempt: number, errorMessage: string) => Promise<void>;
    prunePublished?: () => Promise<void>;
    enqueueIngestion?: (
        payload: ClaimedOutboxEvent['payload'],
        jobId: string,
    ) => Promise<unknown>;
    enqueueDeletion?: (
        payload: ClaimedOutboxEvent['payload'],
        jobId: string,
    ) => Promise<unknown>;
}

function defaultDeps(): Required<OutboxRelayDeps> {
    return {
        claimEvents: claimPendingOutboxEvents,
        markPublished: markOutboxEventsPublished,
        markFailed: markOutboxEventFailed,
        prunePublished: prunePublishedOutboxEvents,
        enqueueIngestion: (payload, jobId) =>
            documentIngestionQueue.add('ingest-document', payload, { jobId }),
        enqueueDeletion: (payload, jobId) =>
            documentDeletionQueue.add('delete-document', payload, { jobId }),
    };
}

export async function relayPendingOutboxBatch(
    deps: OutboxRelayDeps = {},
    batchSize = 20,
): Promise<number> {
    const resolved = { ...defaultDeps(), ...deps };
    const events = await resolved.claimEvents(batchSize);
    const publishedIds: string[] = [];

    for (const event of events) {
        try {
            if (event.eventType === 'document.ingest') {
                await resolved.enqueueIngestion(event.payload, event.dedupeKey);
            } else if (event.eventType === 'document.delete') {
                await resolved.enqueueDeletion(event.payload, event.dedupeKey);
            } else {
                throw new Error(`Unsupported outbox event type: ${event.eventType}`);
            }

            publishedIds.push(event.id);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            await resolved.markFailed(event.id, event.attempts + 1, message);
            logger.error(
                {
                    outboxEventId: event.id,
                    eventType: event.eventType,
                    attempt: event.attempts + 1,
                    err,
                },
                'Failed to publish outbox event to queue',
            );
        }
    }

    if (publishedIds.length > 0) {
        await resolved.markPublished(publishedIds);
    }

    return events.length;
}

export interface OutboxRelayHandle {
    stop(): Promise<void>;
}

export function startOutboxRelay(
    options: { pollIntervalMs?: number; pruneIntervalMs?: number } = {},
    deps: OutboxRelayDeps = {},
): OutboxRelayHandle {
    const pollIntervalMs = options.pollIntervalMs ?? 500;
    const pruneIntervalMs = options.pruneIntervalMs ?? 60 * 60 * 1000;
    const resolved = { ...defaultDeps(), ...deps };

    let stopped = false;
    let inFlight: Promise<void> | null = null;
    let lastPruneAt = Date.now();

    const tick = () => {
        if (stopped || inFlight) {
            return;
        }

        inFlight = (async () => {
            try {
                let processed = 0;
                do {
                    processed = await relayPendingOutboxBatch(resolved);
                } while (!stopped && processed === 20);

                if (Date.now() - lastPruneAt >= pruneIntervalMs) {
                    lastPruneAt = Date.now();
                    await resolved.prunePublished();
                }
            } catch (err) {
                logger.error({ err }, 'Outbox relay tick failed');
            } finally {
                inFlight = null;
            }
        })();
    };

    const timer = setInterval(tick, pollIntervalMs);
    tick();

    return {
        async stop() {
            stopped = true;
            clearInterval(timer);
            if (inFlight) {
                await inFlight;
            }
        },
    };
}
