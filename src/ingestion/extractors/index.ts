import { extractMarkdown } from './markdown.extractor.js';
import { extractPdf } from './pdf.extractor.js';
import { extractPlainText } from './text.extractor.js';
import type { ExtractedTextUnit } from './types.js';

export type { ExtractedTextUnit } from './types.js';

export async function extractDocumentText(
    contentType: string,
    fileBytes: Uint8Array,
): Promise<ExtractedTextUnit[]> {
    switch (contentType) {
        case 'application/pdf':
            return extractPdf(fileBytes);
        case 'text/markdown':
            return extractMarkdown(fileBytes);
        case 'text/plain':
            return extractPlainText(fileBytes);
        default:
            throw new Error(`Unsupported content type: ${contentType}`);
    }
}