import OpenAI from 'openai';
import {
    formatAnswerContextPrompt,
    SYSTEM_ANSWER_PROMPT,
} from './answer-prompt.js';
import type {
    AnswerProvider,
    AnswerStreamEvent,
    GenerateAnswerInput,
} from './provider.types.js';

export class OpenAiAnswerProvider implements AnswerProvider {
    private readonly client: OpenAI;
    private readonly model: string;

    constructor(
        apiKey: string,
        model = 'gpt-4o-mini',
        client?: OpenAI,
        baseURL?: string,
    ) {
        if (!apiKey) {
            throw new Error('OPENAI_API_KEY is required');
        }

        this.client =
            client ??
            new OpenAI({
                apiKey,
                ...(baseURL ? { baseURL } : {}),
                timeout: 60_000,
                maxRetries: 2,
            });
        this.model = model;
    }

    async *streamAnswer(
        input: GenerateAnswerInput,
    ): AsyncIterable<AnswerStreamEvent> {
        const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
            { role: 'system', content: SYSTEM_ANSWER_PROMPT },
        ];

        if (input.history) {
            for (const msg of input.history) {
                messages.push({ role: msg.role, content: msg.content });
            }
        }

        messages.push({
            role: 'user',
            content: formatAnswerContextPrompt(input.question, input.chunks),
        });

        const stream = await this.client.chat.completions.create(
            {
                model: this.model,
                messages,
                temperature: 0.1,
                stream: true,
                stream_options: { include_usage: true },
            },
            { signal: input.signal },
        );

        let inputTokens: number | null = null;
        let outputTokens: number | null = null;

        for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta?.content;
            if (delta) {
                yield { type: 'delta', text: delta };
            }
            if (chunk.usage) {
                inputTokens = chunk.usage.prompt_tokens ?? null;
                outputTokens = chunk.usage.completion_tokens ?? null;
            }
        }

        yield {
            type: 'done',
            model: this.model,
            inputTokens,
            outputTokens,
        };
    }
}
