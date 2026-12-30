import { type Env, env } from '../config/env.js';
import { GeminiAnswerProvider } from './gemini-answer.provider.js';
import { OpenAiAnswerProvider } from './openai-answer.provider.js';
import type { AnswerProvider } from './provider.types.js';

const DEFAULT_GITHUB_MODELS_BASE_URL = 'https://models.github.ai/inference';

export type AnswerProviderConfig = Pick<
    Env,
    | 'EMBEDDING_PROVIDER'
    | 'ANSWER_PROVIDER'
    | 'OPENAI_API_KEY'
    | 'OPENAI_BASE_URL'
    | 'GITHUB_TOKEN'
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
                undefined,
                config.OPENAI_BASE_URL,
            );
        }
        case 'github': {
            if (!config.GITHUB_TOKEN) {
                throw new Error('GITHUB_TOKEN is required when ANSWER_PROVIDER=github');
            }
            return new OpenAiAnswerProvider(
                config.GITHUB_TOKEN,
                config.OPENAI_ANSWER_MODEL,
                undefined,
                config.OPENAI_BASE_URL ?? DEFAULT_GITHUB_MODELS_BASE_URL,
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
