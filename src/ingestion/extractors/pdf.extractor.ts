import { PDFParse } from 'pdf-parse';
import type { ExtractedTextUnit } from './types.js';

export async function extractPdf(
    fileBytes: Uint8Array,
): Promise<ExtractedTextUnit[]> {
    const parser = new PDFParse({ data: fileBytes });
    const result = await parser.getText();

    const units: ExtractedTextUnit[] = [];
    for (const page of result.pages) {
        const content = (page.text ?? '').replace(/\r\n?/g, '\n').trim();
        if (!content) continue;
        units.push({
            content,
            pageNumber: page.num ?? null,
            sectionTitle: null,
        });
    }

    if (units.length === 0) {
        throw new Error('Document contains no extractable text');
    }

    return units;
}