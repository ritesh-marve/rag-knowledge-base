import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

export const supabaseStorage = createClient(
    env.SUPABASE_URL,
    env.SUPABASE_SECRET_KEY,
    {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    },
);