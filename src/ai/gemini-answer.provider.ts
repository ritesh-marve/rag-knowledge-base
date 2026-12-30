import {
    formatAnswerContextPrompt,
    SYSTEM_ANSWER_PROMPT,
} from './answer-prompt.js';
import type {
    AnswerProvider,
    AnswerStreamEvent,
    GenerateAnswerInput,
} from './provider.types.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 60_000;

interface GeminiStreamChunk {
    candidates?: Array<{
        content?: {
            parts?: Array<{ text?: string }>;
        };
    }>;
    usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
    };
    error?: { message?: string };
}

export class GeminiAnswerProvider implements AnswerProvider {
    private readonly model: string;
    private readonly endpoint: string;

    constructor(
        private readonly apiKey: string,
        model = 'gemini-3.5-flash-lite',
    ) {
        if (!apiKey) {
            throw new Error('GEMINI_API_KEY is required');
        }

        this.model = model.startsWith('models/')
            ? model.slice('models/'.length)
            : model;
        this.endpoint = `${BASE}/models/${this.model}:streamGenerateContent?alt=sse`;
    }

    async *streamAnswer(
        input: GenerateAnswerInput,
    ): AsyncIterable<AnswerStreamEvent> {
        const contents: Array<{
            role: 'user' | 'model';
            parts: Array<{ text: string }>;
        }> = [];

        if (input.history) {
            for (const msg of input.history) {
                contents.push({
                    role: msg.role === 'assistant' ? 'model' : 'user',
                    parts: [{ text: msg.content }],
                });
            }
        }

        contents.push({
            role: 'user',
            parts: [
                {
                    text: formatAnswerContextPrompt(
                        input.question,
                        input.chunks,
                    ),
                },
            ],
        });

        const requestBody = JSON.stringify({
            systemInstruction: {
                parts: [{ text: SYSTEM_ANSWER_PROMPT }],
            },
            contents,
            generationConfig: {
                temperature: 0.1,
            },
        });

        let response: Response | null = null;
        for (let attempt = 0; attempt <= 4; attempt += 1) {
            const timeoutSignal = AbortSignal.timeout(TIMEOUT_MS);
            const signal = input.signal
                ? AbortSignal.any([input.signal, timeoutSignal])
                : timeoutSignal;

            response = await fetch(this.endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': this.apiKey,
                },
                body: requestBody,
                signal,
            });

            if ((response.status !== 429 && response.status !== 503) || attempt === 4) {
                break;
            }

            const errorBody = await response.text().catch(() => '');
            const retryMatch = errorBody.match(/retry in\s+([\d.]+)s/i);
            const delayMs = retryMatch
                ? Math.ceil(Number(retryMatch[1]) * 1000) + 1000
                : 5000 * (attempt + 1);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }

        if (!response || !response.ok) {
            const errorBody = response ? await response.text().catch(() => '') : '';
            throw new Error(
                `Gemini answer error ${response?.status ?? 'unknown'}: ${errorBody || response?.statusText || 'Request failed'}`,
            );
        }

        if (!response.body) {
            throw new Error('Gemini answer response did not include a stream body');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let inputTokens: number | null = null;
        let outputTokens: number | null = null;

        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) {
                    break;
                }

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop() ?? '';

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed.startsWith('data:')) {
                        continue;
                    }

                    const payload = trimmed.slice(5).trim();
                    if (!payload || payload === '[DONE]') {
                        continue;
                    }

                    const parsed = JSON.parse(payload) as GeminiStreamChunk;
                    if (parsed.error?.message) {
                        throw new Error(`Gemini stream error: ${parsed.error.message}`);
                    }

                    const parts = parsed.candidates?.[0]?.content?.parts ?? [];
                    for (const part of parts) {
                        if (part.text) {
                            yield { type: 'delta', text: part.text };
                        }
                    }

                    if (parsed.usageMetadata) {
                        if (typeof parsed.usageMetadata.promptTokenCount === 'number') {
                            inputTokens = parsed.usageMetadata.promptTokenCount;
                        }
                        if (typeof parsed.usageMetadata.candidatesTokenCount === 'number') {
                            outputTokens = parsed.usageMetadata.candidatesTokenCount;
                        }
                    }
                }
            }
        } finally {
            reader.releaseLock();
        }

        yield {
            type: 'done',
            model: this.model,
            inputTokens,
            outputTokens,
        };
    }
}
