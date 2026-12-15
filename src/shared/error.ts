export type ErrorCode =
    | 'UNAUTHENTICATED'
    | 'FORBIDDEN'
    | 'VALIDATION_ERROR'
    | 'DOCUMENT_LIMIT_REACHED'
    | 'DOCUMENT_NOT_FOUND'
    | 'CONVERSATION_NOT_FOUND'
    | 'UPLOAD_NOT_CONFIRMED'
    | 'RATE_LIMITED'
    | 'INSUFFICIENT_EVIDENCE'
    | 'NOT_FOUND'
    | 'INTERNAL_ERROR';

export class AppError extends Error {
    public readonly statusCode: number;
    public readonly code: ErrorCode;

    constructor(statusCode: number, code: ErrorCode, message: string) {
        super(message);
        this.name = 'AppError';
        this.statusCode = statusCode;
        this.code = code;
    }
}