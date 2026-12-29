import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EvalReport } from './eval.types.js';

function pct(value: number): string {
    return `${(value * 100).toFixed(1)}%`;
}

export function formatEvalMarkdown(report: EvalReport): string {
    const { summary, thresholds } = report;
    const lines: string[] = [
        `# RAG Evaluation Report (${report.runId})`,
        '',
        `- **Mode:** \`${report.mode}\``,
        `- **Created:** ${report.createdAt}`,
        `- **Status:** ${summary.passed ? 'PASS' : 'FAIL'}`,
        '',
        '## Summary Metrics',
        '',
        '| Metric | Value | Target | Status |',
        '| --- | --- | --- | --- |',
        `| Retrieval Recall@${summary.topK} | ${pct(summary.recallAtK)} | >= ${pct(thresholds.minRecallAtK)} | ${summary.recallAtK >= thresholds.minRecallAtK ? 'PASS' : 'FAIL'} |`,
        `| Citation correctness | ${pct(summary.citationCorrectness)} | >= ${pct(thresholds.minCitationCorrectness)} | ${summary.citationCorrectness >= thresholds.minCitationCorrectness ? 'PASS' : 'FAIL'} |`,
        `| Required-fact coverage | ${pct(summary.factCoverage)} | >= ${pct(thresholds.minFactCoverage)} | ${summary.factCoverage >= thresholds.minFactCoverage ? 'PASS' : 'FAIL'} |`,
        `| Refusal precision | ${pct(summary.refusalPrecision)} | >= ${pct(thresholds.minRefusalPrecision)} | ${summary.refusalPrecision >= thresholds.minRefusalPrecision ? 'PASS' : 'FAIL'} |`,
        '',
        '## Latency & Token Usage',
        '',
        `- **Cases:** ${summary.totalCases} (${summary.answerableCases} answerable, ${summary.unanswerableCases} unanswerable)`,
        `- **Mean retrieval latency:** ${summary.meanRetrievalLatencyMs} ms`,
        `- **Mean total latency:** ${summary.meanTotalLatencyMs} ms (p95: ${summary.p95TotalLatencyMs} ms)`,
        `- **Tokens:** ${summary.totalInputTokens} input / ${summary.totalOutputTokens} output / ${summary.totalEmbeddingTokens} embedding`,
    ];

    if (summary.failures.length > 0) {
        lines.push('', '## Threshold Failures', '');
        for (const failure of summary.failures) {
            lines.push(`- ${failure}`);
        }
    }

    lines.push(
        '',
        '## Case Results',
        '',
        '| ID | Category | Recall | Citations | Fact Coverage | Refusal | Latency (ms) |',
        '| --- | --- | --- | --- | --- | --- | --- |',
    );

    for (const c of report.cases) {
        const recall =
            c.retrievalRecallHit === null
                ? 'n/a'
                : c.retrievalRecallHit
                  ? 'hit'
                  : 'miss';
        const citations = c.citationCorrect ? 'ok' : 'fail';
        const facts =
            c.factCoverage === null ? 'n/a' : pct(c.factCoverage);
        const refusal = c.mustRefuse
            ? c.refused
                ? 'refused (tp)'
                : 'answered (fn)'
            : c.refused
              ? 'false refusal (fp)'
              : 'answered (tn)';
        lines.push(
            `| ${c.id} | ${c.category} | ${recall} | ${citations} | ${facts} | ${refusal} | ${c.totalLatencyMs} |`,
        );
    }

    return `${lines.join('\n')}\n`;
}

export async function writeEvalReport(
    report: EvalReport,
    outputDir = path.resolve(process.cwd(), 'evaluation-reports'),
): Promise<{ jsonPath: string; markdownPath: string }> {
    await mkdir(outputDir, { recursive: true });
    const jsonPath = path.join(outputDir, `${report.runId}.json`);
    const markdownPath = path.join(outputDir, `${report.runId}.md`);

    await Promise.all([
        writeFile(jsonPath, JSON.stringify(report, null, 2), 'utf-8'),
        writeFile(markdownPath, formatEvalMarkdown(report), 'utf-8'),
    ]);

    return { jsonPath, markdownPath };
}
