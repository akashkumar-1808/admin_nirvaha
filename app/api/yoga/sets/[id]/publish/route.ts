import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import { validateYogaSetInput } from '@/lib/validations/yoga';
import { inspectSetPoseAvailability, requireAdminOrError } from '@/lib/yogaServer';
import { calculateYogaSetTotalDuration, type YogaPracticeSet, type YogaPublicationStatus } from '@/types/yoga';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, context: RouteContext) {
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

    let body: { action?: string } = {};
    try {
      body = (await req.json()) as { action?: string };
    } catch {
      // Defaults to publish
    }

    const action = body?.action || 'publish';
    if (!['publish', 'unpublish', 'archive'].includes(action)) {
      return apiError('Action must be publish, unpublish, or archive.', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    let targetStatus: YogaPublicationStatus = 'published';
    if (action === 'unpublish') targetStatus = 'draft';
    if (action === 'archive') targetStatus = 'archived';

    const { unavailablePoseIds } = await inspectSetPoseAvailability(
      adminDb,
      existing.poses || []
    );

    if (targetStatus === 'published') {
      const check = validateYogaSetInput({ ...existing, publicationStatus: 'published' });
      if (!check.isValid) {
        return apiError(
          check.errors[0] || 'Practice set cannot be published with incomplete data.',
          400,
          ApiErrorCode.VALIDATION_ERROR,
          { errors: check.errors }
        );
      }

      if (unavailablePoseIds.length > 0) {
        return apiError(
          'Practice set cannot be published because one or more referenced poses are unpublished, archived, or missing.',
          400,
          'UNAVAILABLE_POSES_IN_SET',
          { unavailablePoseIds }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const actor = guard.auth.email || guard.auth.uid || 'admin';
    const totalDurationSeconds = calculateYogaSetTotalDuration(
      existing.poses || [],
      existing.preparationCountdownSeconds || 0
    );

    await docRef.update({
      publicationStatus: targetStatus,
      poseCount: (existing.poses || []).length,
      totalDurationSeconds,
      updatedAt: nowIso,
      updatedBy: actor,
    });

    const updatedSnap = await docRef.get();
    return apiSuccess({
      ...(updatedSnap.data() as YogaPracticeSet),
      id,
      unavailablePoseIds,
      hasUnavailablePoses: unavailablePoseIds.length > 0,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
