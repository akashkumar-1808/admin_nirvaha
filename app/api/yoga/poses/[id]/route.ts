import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import { validateUpdateYogaPoseInput } from '@/lib/validations/yoga';
import {
  findPublishedSetsUsingPose,
  getCallerAdminStatus,
  requireAdminOrError,
} from '@/lib/yogaServer';
import { deleteYogaStorageObject } from '@/lib/yogaStorage';
import type { YogaPose } from '@/types/yoga';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const { id } = await context.params;
    const snap = await adminDb.collection('yoga_poses').doc(id).get();
    if (!snap.exists) {
      return apiError(`Yoga pose ${id} not found`, 404, ApiErrorCode.NOT_FOUND);
    }

    const pose = { ...(snap.data() as YogaPose), id: snap.id };
    const isAdmin = await getCallerAdminStatus(req);
    if (!isAdmin && pose.publicationStatus !== 'published') {
      return apiError(`Yoga pose ${id} not found`, 404, ApiErrorCode.NOT_FOUND);
    }

    return apiSuccess(pose);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(req: NextRequest, context: RouteContext) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const guard = await requireAdminOrError(req);
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const docRef = adminDb.collection('yoga_poses').doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return apiError(`Yoga pose ${id} not found`, 404, ApiErrorCode.NOT_FOUND);
    }

    const existing = { ...(snap.data() as YogaPose), id: snap.id };

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return apiError('Invalid JSON request body', 400, ApiErrorCode.BAD_REQUEST);
    }

    const validation = validateUpdateYogaPoseInput(rawBody, existing);
    if (!validation.isValid || !validation.sanitized) {
      return apiError(
        validation.errors[0] || 'Yoga pose update validation failed',
        400,
        ApiErrorCode.VALIDATION_ERROR,
        { errors: validation.errors }
      );
    }

    const sanitized = validation.sanitized;
    const nowIso = new Date().toISOString();
    const actor = guard.auth.email || guard.auth.uid || 'admin';

    const updatedPose: YogaPose = {
      ...existing,
      ...sanitized,
      id: existing.id,
      createdAt: existing.createdAt,
      createdBy: existing.createdBy,
      updatedBy: actor,
      updatedAt: nowIso,
    };

    await docRef.set(updatedPose);

    // Clean up replaced Firebase Storage asset only after Firestore write succeeds
    const oldPath = existing.media?.storagePath;
    const newPath = updatedPose.media?.storagePath;
    if (oldPath && oldPath !== newPath) {
      await deleteYogaStorageObject(oldPath);
    }

    const affectedPublishedSets =
      updatedPose.publicationStatus !== 'published'
        ? await findPublishedSetsUsingPose(adminDb, existing.id)
        : [];

    return apiSuccess({
      ...updatedPose,
      affectedPublishedSets,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  return PUT(req, context);
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const guard = await requireAdminOrError(req);
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get('mode') === 'archive' ? 'archive' : 'delete';

    const docRef = adminDb.collection('yoga_poses').doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return apiError(`Yoga pose ${id} not found`, 404, ApiErrorCode.NOT_FOUND);
    }

    const existing = { ...(snap.data() as YogaPose), id: snap.id };
    const affectedPublishedSets = await findPublishedSetsUsingPose(adminDb, id);

    if (mode === 'archive') {
      const nowIso = new Date().toISOString();
      const actor = guard.auth.email || guard.auth.uid || 'admin';
      await docRef.update({
        publicationStatus: 'archived',
        updatedAt: nowIso,
        updatedBy: actor,
      });
      return apiSuccess({
        id,
        archived: true,
        publicationStatus: 'archived',
        affectedPublishedSets,
      });
    }

    await docRef.delete();
    if (existing.media?.storagePath) {
      await deleteYogaStorageObject(existing.media.storagePath);
    }

    return apiSuccess({
      id,
      deleted: true,
      storageCleaned: Boolean(existing.media?.storagePath),
      affectedPublishedSets,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
