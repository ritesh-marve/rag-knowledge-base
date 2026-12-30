const CITATION_GROUP_REGEX = /\[\s*S\d+(?:\s*[,;]\s*S\d+)*\s*\]/gi;
const SOURCE_INDEX_REGEX = /S(\d+)/gi;

/**
 * Extracts chunks referenced by inline `[S1]` or grouped `[S1, S2]` markers.
 */
export function selectCitedChunks<T>(answer: string, chunks: T[]): T[] {
    const referenced = new Set<number>();

    for (const groupMatch of answer.matchAll(CITATION_GROUP_REGEX)) {
        for (const indexMatch of groupMatch[0].matchAll(SOURCE_INDEX_REGEX)) {
            const idx = Number(indexMatch[1]);
            if (Number.isInteger(idx) && idx >= 1 && idx <= chunks.length) {
                referenced.add(idx);
            }
        }
    }

    if (referenced.size === 0) {
        return [];
    }

    return chunks.filter((_, index) => referenced.has(index + 1));
}

const MODEL_REFUSAL_PHRASES = [
    'insufficient evidence',
    'could not find enough evidence',
    'not contain enough evidence',
    'cannot answer',
    'do not specify',
    'does not specify',
    'do not mention',
    'does not mention',
];

export function isModelRefusal(answer: string): boolean {
    const lower = answer.toLowerCase();
    return MODEL_REFUSAL_PHRASES.some((phrase) => lower.includes(phrase));
}

export function buildCitationRetryQuestion(
    question: string,
    previousAnswer: string,
): string {
    return [
        question,
        '',
        `Previous draft answer (missing inline [S1] citations): ${previousAnswer}`,
        'Rewrite the answer using ONLY the retrieved passages and include inline source labels like [S1] for every claim.',
    ].join('\n');
}
