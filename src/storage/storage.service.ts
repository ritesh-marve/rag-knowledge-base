import { AppError } from '../shared/error.js';
import { logger } from '../shared/logger.js';
import { env } from '../config/env.js';
import { supabaseStorage } from './supabase.client.js';

export interface SignedDocumentUpload {
    bucket: string;
    path: string;
    token: string;
}

export async function createDocumentSignedUpload(
    storageKey: string,
): Promise<SignedDocumentUpload> {
    const { data, error } = await supabaseStorage.storage
        .from(env.SUPABASE_DOCUMENTS_BUCKET)
        .createSignedUploadUrl(storageKey);

    if (error || !data) {
        logger.error({ err: error }, 'Failed to create document upload token');

        throw new AppError(
            502,
            'INTERNAL_ERROR',
            'Unable to create document upload permission',
        );
    }

    return {
        bucket: env.SUPABASE_DOCUMENTS_BUCKET,
        path: data.path,
        token: data.token,
    };
}


export async function documentObjectExists(
    storageKey: string,
): Promise<boolean> {
    try {
        const { data } = await supabaseStorage.storage
            .from(env.SUPABASE_DOCUMENTS_BUCKET)
            .exists(storageKey);

        return data;
    } catch (err) {
        logger.error({ err }, 'Failed to verify document object');

        throw new AppError(
            502,
            'INTERNAL_ERROR',
            'Unable to verify document upload',
        );
    }
}


export async function downloadDocumentObject(
    storageKey: string,
): Promise<Uint8Array> {
    const { data, error } = await supabaseStorage.storage
        .from(env.SUPABASE_DOCUMENTS_BUCKET)
        .download(storageKey);

    if (error || !data) {
        logger.error(
            { err: error },
            'Failed to download document object for ingestion',
        );

        throw new AppError(
            502,
            'INTERNAL_ERROR',
            'Unable to download document for processing',
        );
    }

    return new Uint8Array(await data.arrayBuffer());
}


export interface SignedDocumentDownload {
    url: string;
    expiresInSeconds: number;
}

export async function createDocumentSignedDownload(
    storageKey: string,
    filename: string,
    expiresInSeconds = 60,
): Promise<SignedDocumentDownload> {
    const { data, error } = await supabaseStorage.storage
        .from(env.SUPABASE_DOCUMENTS_BUCKET)
        .createSignedUrl(storageKey, expiresInSeconds, {
            download: filename,
        });

    if (error || !data?.signedUrl) {
        logger.error({ err: error }, 'Failed to create document download URL');

        throw new AppError(
            502,
            'INTERNAL_ERROR',
            'Unable to create document download link',
        );
    }

    return {
        url: data.signedUrl,
        expiresInSeconds,
    };
}

export async function deleteDocumentObject(
    storageKey: string,
): Promise<void> {
    const { error } = await supabaseStorage.storage
        .from(env.SUPABASE_DOCUMENTS_BUCKET)
        .remove([storageKey]);

    if (error) {
        logger.error(
            { err: error },
            'Failed to delete document object',
        );

        throw new AppError(
            502,
            'INTERNAL_ERROR',
            'Unable to delete document object',
        );
    }
}