import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
        .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
        .default('info'),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().url(),
    CLERK_SECRET_KEY: z.string().min(1),
    SUPABASE_URL: z.string().url(),
    SUPABASE_SECRET_KEY: z.string().min(1),
    SUPABASE_DOCUMENTS_BUCKET: z.string().min(1).default('documents'),
    EMBEDDING_PROVIDER: z.enum(['openai', 'gemini']).default('openai'),
    ANSWER_PROVIDER: z.enum(['openai', 'gemini', 'github']).optional(),
    OPENAI_API_KEY: z.string().min(1).optional(),
    OPENAI_BASE_URL: z.string().url().optional(),
    GITHUB_TOKEN: z.string().min(1).optional(),
    OPENAI_EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
    OPENAI_EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1536),
    OPENAI_ANSWER_MODEL: z.string().min(1).default('gpt-4o-mini'),
    GEMINI_API_KEY: z.string().min(1).optional(),
    GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),
    GEMINI_EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1536),
    GEMINI_ANSWER_MODEL: z.string().min(1).default('gemini-3.5-flash-lite'),
}).superRefine((value, ctx) => {
    const effectiveAnswerProvider = value.ANSWER_PROVIDER ?? value.EMBEDDING_PROVIDER;

    if (
        (value.EMBEDDING_PROVIDER === 'openai' || effectiveAnswerProvider === 'openai') &&
        !value.OPENAI_API_KEY
    ) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['OPENAI_API_KEY'],
            message: 'OPENAI_API_KEY is required when using OpenAI provider',
        });
    }

    if (effectiveAnswerProvider === 'github' && !value.GITHUB_TOKEN) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['GITHUB_TOKEN'],
            message: 'GITHUB_TOKEN is required when ANSWER_PROVIDER=github',
        });
    }

    if (
        (value.EMBEDDING_PROVIDER === 'gemini' || effectiveAnswerProvider === 'gemini') &&
        !value.GEMINI_API_KEY
    ) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['GEMINI_API_KEY'],
            message: 'GEMINI_API_KEY is required when using Gemini provider',
        });
    }

});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(rawEnv: NodeJS.ProcessEnv): Env {
    const result = envSchema.safeParse(rawEnv);

    if (!result.success) {
        console.error('Invalid environment configuration:', result.error.flatten().fieldErrors);
        throw new Error('Invalid environment configuration');
    }

    return result.data;
}

export const env = parseEnv(process.env);