import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import { validateYogaSetInput } from '@/lib/validations/yoga';
import {
  getCallerAdminStatus,
  inspectSetPoseAvailability,
  requireAdminOrError,
} from '@/lib/yogaServer';
import { deleteYogaStorageObject } from '@/lib/yogaStorage';
import type { YogaPracticeSet } from '@/types/yoga';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const { id } = await context.params;
    const snap = await adminDb.collection('yoga_sets').doc(id).get();
    if (!snap.exists) {
      return apiError(`Practice set ${id} not found`, 404, ApiErrorCode.NOT_FOUND);
    }

    const setDoc = { ...(snap.data() as YogaPracticeSet), id: snap.id };
    const isAdmin = await getCallerAdminStatus(req);
    if (!isAdmin && setDoc.publicationStatus !== 'published') {
      return apiError(`Practice set ${id} not found`, 404, ApiErrorCode.NOT_FOUND);
    }

    const { poseMap, unavailablePoseIds } = await inspectSetPoseAvailability(
      adminDb,
      setDoc.poses || []
    );

    const visiblePoses = isAdmin
      ? poseMap
      : Object.fromEntries(
          Object.entries(poseMap).filter(([, pose]) => pose.publicationStatus === 'published')
        );

    return apiSuccess({
      ...setDoc,
      unavailablePoseIds,
      hasUnavailablePoses: unavailablePoseIds.length > 0,
      resolvedPoses: visiblePoses,
    });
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
    const docRef = adminDb.collection('yoga_sets').doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return apiError(`Practice set ${id} not found`, 404, ApiErrorCode.NOT_FOUND);
    }

    const existing = { ...(snap.data() as YogaPracticeSet), id: snap.id };

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return apiError('Invalid JSON request body', 400, ApiErrorCode.BAD_REQUEST);
    }

    const validation = validateYogaSetInput(rawBody, existing);
    if (!validation.isValid || !validation.sanitized) {
      return apiError(
        validation.errors[0] || 'Practice set update validation failed',
        400,
        ApiErrorCode.VALIDATION_ERROR,
        { errors: validation.errors }
      );
    }

    const sanitized = validation.sanitized;
    const { poseMap, unavailablePoseIds } = await inspectSetPoseAvailability(
      adminDb,
      sanitized.poses
    );

    const missingIds = sanitized.poses
      .map((p) => p.poseId)
      .filter((poseId) => !poseMap[poseId]);
    if (missingIds.length > 0) {
      return apiError(
        `Referenced pose(s) do not exist: ${missingIds.join(', ')}`,
        400,
        'MISSING_POSES',
        { missingPoseIds: missingIds }
      );
    }

    if (sanitized.publicationStatus === 'published' && unavailablePoseIds.length > 0) {
      return apiError(
        'Cannot keep or publish a practice set that includes unpublished or archived poses.',
        400,
        'UNAVAILABLE_POSES_IN_SET',
        { unavailablePoseIds }
      );
    }

    const nowIso = new Date().toISOString();
    const actor = guard.auth.email || guard.auth.uid || 'admin';

    const updatedSet: YogaPracticeSet = {
      ...existing,
      ...sanitized,
      id: existing.id,
      createdAt: existing.createdAt,
      createdBy: existing.createdBy,
      updatedBy: actor,
      updatedAt: nowIso,
    };

    await docRef.set(updatedSet);

    const oldPath = existing.coverMedia?.storagePath;
    const newPath = updatedSet.coverMedia?.storagePath;
    if (oldPath && oldPath !== newPath) {
      await deleteYogaStorageObject(oldPath);
    }

    return apiSuccess({
      ...updatedSet,
      unavailablePoseIds,
      hasUnavailablePoses: unavailablePoseIds.length > 0,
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

    const docRef = adminDb.collection('yoga_sets').doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return apiError(`Practice set ${id} not found`, 404, ApiErrorCode.NOT_FOUND);
    }

    const existing = { ...(snap.data() as YogaPracticeSet), id: snap.id };

    if (mode === 'archive') {
      const nowIso = new Date().toISOString();
      const actor = guard.auth.email || guard.auth.uid || 'admin';
      await docRef.update({
        publicationStatus: 'archived',
        updatedAt: nowIso,
        updatedBy: actor,
      });
      return apiSuccess({ id, archived: true, publicationStatus: 'archived' });
    }

    await docRef.delete();
    if (existing.coverMedia?.storagePath) {
      await deleteYogaStorageObject(existing.coverMedia.storagePath);
    }

    return apiSuccess({
      id,
      deleted: true,
      storageCleaned: Boolean(existing.coverMedia?.storagePath),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
