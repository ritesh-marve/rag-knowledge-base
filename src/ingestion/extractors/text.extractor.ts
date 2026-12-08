import type { ExtractedTextUnit } from './types.js';

export function extractPlainText(
    fileBytes: Uint8Array,
): ExtractedTextUnit[] {
    const content = new TextDecoder('utf-8', { fatal: true })
        .decode(fileBytes)
        .replace(/\r\n?/g, '\n')
        .trim();

    if (!content) {
        throw new Error('Document contains no extractable text');
    }

    return [
        {
            content,
            pageNumber: null,
            sectionTitle: null,
        },
    ];
}