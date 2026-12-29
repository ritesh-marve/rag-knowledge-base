import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { writeEvalReport } from '../src/module/eval/eval.report.js';
import { parseGoldenDataset } from '../src/module/eval/eval.scoring.js';
import {
    createOfflineFixtureEvalDeps,
    loadFixtureDocuments,
    runEvaluation,
    type EvalServiceDeps,
} from '../src/module/eval/eval.service.js';

function parseArgs(argv: string[]): {
    mode: 'offline' | 'live';
    datasetPath: string;
    outputDir: string;
} {
    let mode: 'offline' | 'live' = 'offline';
    let datasetPath = path.resolve(process.cwd(), 'eval', 'golden.jsonl');
    let outputDir = path.resolve(process.cwd(), 'evaluation-reports');

    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--mode' && argv[i + 1]) {
            const val = argv[i + 1];
            if (val !== 'offline' && val !== 'live') {
                throw new Error(`Invalid --mode "${val}". Expected offline or live.`);
            }
            mode = val;
            i += 1;
        } else if (arg === '--dataset' && argv[i + 1]) {
            datasetPath = path.resolve(process.cwd(), argv[i + 1]!);
            i += 1;
        } else if (arg === '--out' && argv[i + 1]) {
            outputDir = path.resolve(process.cwd(), argv[i + 1]!);
            i += 1;
        }
    }

    return { mode, datasetPath, outputDir };
}

async function createLiveEvalDeps(
    fixturesRoot: string,
): Promise<{ deps: EvalServiceDeps; cleanup: () => Promise<void> }> {
    const [{ closeDatabase, db }, schema, embFactory, ansFactory, retrieval] =
        await Promise.all([
            import('../src/db/index.js'),
            import('../src/db/schema.js'),
            import('../src/ai/embedding-provider.factory.js'),
            import('../src/ai/answer-provider.factory.js'),
            import('../src/module/retrieval/retrieval.service.js'),
        ]);

    const embeddingProvider = embFactory.createEmbeddingProvider();
    const answerProvider = ansFactory.createAnswerProvider();
    const seededWorkspaces = new Map<string, string>();
    let lastEmbeddingTokens = 0;

    async function seedWorkspaceFixture(
        workspaceFixture: string,
    ): Promise<string> {
        const existing = seededWorkspaces.get(workspaceFixture);
        if (existing) {
            return existing;
        }

        const runToken = randomUUID().slice(0, 8);
        const [workspace] = await db
            .insert(schema.workspaces)
            .values({
                clerkOrgId: `eval-${workspaceFixture}-${runToken}`,
                name: `Eval Fixture (${workspaceFixture})`,
            })
            .returning({ id: schema.workspaces.id });

        if (!workspace) {
            throw new Error(
                `Failed to create eval workspace for ${workspaceFixture}`,
            );
        }

        const fixtureDir = path.join(fixturesRoot, workspaceFixture);
        const fixtureDocs = await loadFixtureDocuments(fixtureDir);

        for (const fixtureDoc of fixtureDocs) {
            const [doc] = await db
                .insert(schema.documents)
                .values({
                    workspaceId: workspace.id,
                    originalFilename: fixtureDoc.filename,
                    contentType: fixtureDoc.contentType,
                    sizeBytes: fixtureDoc.sizeBytes,
                    storageKey: `eval/${runToken}/${fixtureDoc.filename}`,
                    status: 'ready',
                })
                .returning({ id: schema.documents.id });

            if (!doc) {
                throw new Error(
                    `Failed to insert fixture doc ${fixtureDoc.filename}`,
                );
            }

            if (fixtureDoc.chunks.length === 0) continue;

            const embedded = await embeddingProvider.embedTexts(
                fixtureDoc.chunks.map((c) => c.content),
                { taskType: 'document' },
            );
            lastEmbeddingTokens += embedded.totalTokens;

            await db.insert(schema.documentChunks).values(
                fixtureDoc.chunks.map((chunk, idx) => ({
                    workspaceId: workspace.id,
                    documentId: doc.id,
                    chunkIndex: chunk.chunkIndex,
                    content: chunk.content,
                    pageNumber: chunk.pageNumber,
                    sectionTitle: chunk.sectionTitle,
                    embedding: embedded.vectors[idx]!,
                })),
            );
        }

        seededWorkspaces.set(workspaceFixture, workspace.id);
        return workspace.id;
    }

    const deps: EvalServiceDeps = {
        mode: 'live',
        resolveWorkspaceId: seedWorkspaceFixture,
        retrieve: async (workspaceId, question) => {
            lastEmbeddingTokens = 0;
            const result = await retrieval.retrieveRelevantChunks(
                workspaceId,
                question,
                {},
                {
                    embedQuery: async (text) => {
                        const res = await embeddingProvider.embedTexts(
                            [text],
                            { taskType: 'query' },
                        );
                        lastEmbeddingTokens += res.totalTokens;
                        return res.vectors[0]!;
                    },
                    searchVector: (await import('../src/module/retrieval/retrieval.repository.js'))
                        .searchVectorChunks,
                    searchFts: (await import('../src/module/retrieval/retrieval.repository.js'))
                        .searchFtsChunks,
                },
            );
            return { result, embeddingTokens: lastEmbeddingTokens };
        },
        getAnswerProvider: () => answerProvider,
    };

    const cleanup = async () => {
        try {
            for (const workspaceId of seededWorkspaces.values()) {
                await db
                    .delete(schema.workspaces)
                    .where(eq(schema.workspaces.id, workspaceId));
            }
        } finally {
            await closeDatabase();
        }
    };

    return { deps, cleanup };
}

async function main() {
    const { mode, datasetPath, outputDir } = parseArgs(process.argv.slice(2));
    const rawDataset = await readFile(datasetPath, 'utf-8');
    const cases = parseGoldenDataset(rawDataset);
    const fixturesRoot = path.resolve(process.cwd(), 'eval', 'fixtures');

    let deps: EvalServiceDeps;
    let cleanup: (() => Promise<void>) | undefined;

    if (mode === 'live') {
        const live = await createLiveEvalDeps(fixturesRoot);
        deps = live.deps;
        cleanup = live.cleanup;
    } else {
        deps = createOfflineFixtureEvalDeps(fixturesRoot);
    }

    try {
        const report = await runEvaluation(cases, deps);
        const { jsonPath, markdownPath } = await writeEvalReport(
            report,
            outputDir,
        );

        const s = report.summary;
        console.log(
            `[eval:${report.mode}] ${s.passed ? 'PASS' : 'FAIL'} | cases=${s.totalCases} | recall@${s.topK}=${(s.recallAtK * 100).toFixed(1)}% | citations=${(s.citationCorrectness * 100).toFixed(1)}% | facts=${(s.factCoverage * 100).toFixed(1)}% | refusal=${(s.refusalPrecision * 100).toFixed(1)}%`,
        );
        console.log(`Reports written:\n  - ${jsonPath}\n  - ${markdownPath}`);

        if (!s.passed) {
            console.error('Threshold failures:', s.failures.join('; '));
            process.exitCode = 1;
        }
    } finally {
        if (cleanup) {
            await cleanup();
        }
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
