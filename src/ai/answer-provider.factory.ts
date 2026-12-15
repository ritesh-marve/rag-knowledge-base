import { type Env, env } from '../config/env.js';
import { GeminiAnswerProvider } from './gemini-answer.provider.js';
import { OpenAiAnswerProvider } from './openai-answer.provider.js';
import type { AnswerProvider } from './provider.types.js';

export type AnswerProviderConfig = Pick<
    Env,
    | 'EMBEDDING_PROVIDER'
    | 'ANSWER_PROVIDER'
    | 'OPENAI_API_KEY'
    | 'OPENAI_ANSWER_MODEL'
    | 'GEMINI_API_KEY'
    | 'GEMINI_ANSWER_MODEL'
>;

export function createAnswerProvider(
    config: AnswerProviderConfig = env,
): AnswerProvider {
    const provider = config.ANSWER_PROVIDER ?? config.EMBEDDING_PROVIDER;

    switch (provider) {
        case 'openai': {
            if (!config.OPENAI_API_KEY) {
                throw new Error('OPENAI_API_KEY is required when using OpenAI answer provider');
            }
            return new OpenAiAnswerProvider(
                config.OPENAI_API_KEY,
                config.OPENAI_ANSWER_MODEL,
            );
        }
        case 'gemini': {
            if (!config.GEMINI_API_KEY) {
                throw new Error('GEMINI_API_KEY is required when using Gemini answer provider');
            }
            return new GeminiAnswerProvider(
                config.GEMINI_API_KEY,
                config.GEMINI_ANSWER_MODEL,
            );
        }
        default: {
            const exhaustive: never = provider;
            throw new Error(`Unsupported answer provider: ${String(exhaustive)}`);
        }
    }
}
