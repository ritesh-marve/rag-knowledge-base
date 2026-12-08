import type { ExtractedTextUnit } from './extractors/types.js';

export interface ChunkingOptions {
    maxChars?: number;
    overlapChars?: number;
}

export interface TextChunk {
    chunkIndex: number;
    content: string;
    pageNumber: number | null;
    sectionTitle: string | null;
}

function findSplitPoint(text: string, start: number, maxEnd: number): number {
    if (maxEnd >= text.length) {
        return text.length;
    }

    const minBreak = start + Math.floor((maxEnd - start) / 2);

    const paragraphBreak = text.lastIndexOf('\n\n', maxEnd);
    if (paragraphBreak >= minBreak) {
        return paragraphBreak;
    }

    const lineBreak = text.lastIndexOf('\n', maxEnd);
    if (lineBreak >= minBreak) {
        return lineBreak;
    }

    const spaceBreak = text.lastIndexOf(' ', maxEnd);
    if (spaceBreak >= minBreak) {
        return spaceBreak;
    }

    return maxEnd;
}

export function chunkExtractedUnits(
    units: ExtractedTextUnit[],
    options: ChunkingOptions = {},
): TextChunk[] {
    const maxChars = options.maxChars ?? 1500;
    const overlapChars = options.overlapChars ?? 200;

    if (overlapChars >= maxChars) {
        throw new Error('overlapChars must be smaller than maxChars');
    }

    const chunks: TextChunk[] = [];
    let chunkIndex = 0;

    for (const unit of units) {
        const text = unit.content.trim();
        if (!text) continue;

        let start = 0;
        while (start < text.length) {
            const maxEnd = Math.min(start + maxChars, text.length);
            const end = findSplitPoint(text, start, maxEnd);
            const slice = text.slice(start, end).trim();

            if (slice) {
                chunks.push({
                    chunkIndex,
                    content: slice,
                    pageNumber: unit.pageNumber,
                    sectionTitle: unit.sectionTitle,
                });
                chunkIndex += 1;
            }

            if (end >= text.length) {
                break;
            }

            start = Math.max(end - overlapChars, start + 1);
        }
    }

    return chunks;
}