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
    OPENAI_API_KEY: z.string().min(1),
    OPENAI_EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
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