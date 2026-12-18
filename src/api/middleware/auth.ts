import { verifyToken } from '@clerk/backend';
import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';
import { db } from '../../db/index.js';
import { workspaceMembers, workspaces } from '../../db/schema.js';
import { AppError } from '../../shared/error.js';

export type WorkspaceRole = 'owner' | 'member';

export interface AuthContext {
    workspaceId: string;
    clerkUserId: string;
    clerkOrgId: string;
    role: WorkspaceRole;
}

declare global {
    namespace Express {
        interface Request {
            authContext?: AuthContext;
        }
    }
}

export interface VerifiedClaims {
    clerkUserId: string;
    clerkOrgId?: string;
    orgRole?: string;
}

export type TokenVerifier = (token: string) => Promise<VerifiedClaims>;
export type WorkspaceResolver = (claims: {
    clerkUserId: string;
    clerkOrgId: string;
    role: WorkspaceRole;
}) => Promise<string>;

async function defaultVerifyToken(token: string): Promise<VerifiedClaims> {
    const payload = await verifyToken(token, { secretKey: env.CLERK_SECRET_KEY });
    const v2Org =
        typeof payload.o === 'object' && payload.o !== null
            ? (payload.o as Record<string, unknown>)
            : undefined;

    const orgId =
        typeof payload.org_id === 'string'
            ? payload.org_id
            : typeof v2Org?.id === 'string'
              ? v2Org.id
              : undefined;
    const orgRole =
        typeof payload.org_role === 'string'
            ? payload.org_role
            : typeof v2Org?.rol === 'string'
              ? v2Org.rol
              : undefined;

    return {
        clerkUserId: payload.sub,
        clerkOrgId: orgId,
        orgRole,
    };
}

async function defaultResolveWorkspace(claims: {
    clerkUserId: string;
    clerkOrgId: string;
    role: WorkspaceRole;
}): Promise<string> {
    let [workspace] = await db
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.clerkOrgId, claims.clerkOrgId))
        .limit(1);

    if (!workspace) {
        const [inserted] = await db
            .insert(workspaces)
            .values({
                clerkOrgId: claims.clerkOrgId,
                name: claims.clerkOrgId,
            })
            .onConflictDoNothing()
            .returning({ id: workspaces.id });

        workspace =
            inserted ??
            (
                await db
                    .select({ id: workspaces.id })
                    .from(workspaces)
                    .where(eq(workspaces.clerkOrgId, claims.clerkOrgId))
                    .limit(1)
            )[0];
    }

    if (!workspace) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to resolve workspace');
    }

    await db
        .insert(workspaceMembers)
        .values({
            workspaceId: workspace.id,
            clerkUserId: claims.clerkUserId,
            role: claims.role,
        })
        .onConflictDoUpdate({
            target: [workspaceMembers.workspaceId, workspaceMembers.clerkUserId],
            set: { role: claims.role },
        });

    return workspace.id;
}

export interface AuthMiddlewareDeps {
    verifyToken?: TokenVerifier;
    resolveWorkspace?: WorkspaceResolver;
}

export function createAuthMiddleware(deps: AuthMiddlewareDeps = {}) {
    const verify = deps.verifyToken ?? defaultVerifyToken;
    const resolveWorkspace = deps.resolveWorkspace ?? defaultResolveWorkspace;

    return async (req: Request, _res: Response, next: NextFunction) => {
        const header = req.headers.authorization;
        if (!header?.startsWith('Bearer ')) {
            throw new AppError(401, 'UNAUTHENTICATED', 'Missing or invalid authorization header');
        }

        const token = header.slice('Bearer '.length).trim();
        if (!token) {
            throw new AppError(401, 'UNAUTHENTICATED', 'Missing bearer token');
        }

        let claims: VerifiedClaims;
        try {
            claims = await verify(token);
        } catch {
            throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired session token');
        }

        if (!claims.clerkOrgId) {
            throw new AppError(403, 'FORBIDDEN', 'An active organization is required');
        }

        const role: WorkspaceRole =
            claims.orgRole === 'org:admin' || claims.orgRole === 'admin'
                ? 'owner'
                : 'member';
        const workspaceId = await resolveWorkspace({
            clerkUserId: claims.clerkUserId,
            clerkOrgId: claims.clerkOrgId,
            role,
        });

        req.authContext = {
            workspaceId,
            clerkUserId: claims.clerkUserId,
            clerkOrgId: claims.clerkOrgId,
            role,
        };

        next();
    };
}

export function requireRole(requiredRole: WorkspaceRole) {
    return (req: Request, _res: Response, next: NextFunction) => {
        if (!req.authContext) {
            throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
        }
        if (requiredRole === 'owner' && req.authContext.role !== 'owner') {
            throw new AppError(403, 'FORBIDDEN', 'Owner role required for this action');
        }
        next();
    };
}

export function getAuthContext(req: Request): AuthContext {
    if (!req.authContext) {
        throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
    }
    return req.authContext;
}