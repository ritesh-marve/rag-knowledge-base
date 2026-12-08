import type { ExtractedTextUnit } from './types.js';

export function extractMarkdown(
    fileBytes: Uint8Array,
): ExtractedTextUnit[] {
    const raw = new TextDecoder('utf-8', { fatal: true })
        .decode(fileBytes)
        .replace(/\r\n?/g, '\n')
        .trim();

    if (!raw) {
        throw new Error('Document contains no extractable text');
    }

    const lines = raw.split('\n');
    const units: ExtractedTextUnit[] = [];

    let currentTitle: string | null = null;
    let buffer: string[] = [];

    const flush = () => {
        const content = buffer.join('\n').trim();
        if (content) {
            units.push({
                content,
                pageNumber: null,
                sectionTitle: currentTitle,
            });
        }
        buffer = [];
    };

    for (const line of lines) {
        const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
        if (headingMatch) {
            flush();
            currentTitle = headingMatch[2]?.trim() ?? null;
        }
        buffer.push(line);
    }

    flush();

    if (units.length === 0) {
        throw new Error('Document contains no extractable text');
    }

    return units;
}