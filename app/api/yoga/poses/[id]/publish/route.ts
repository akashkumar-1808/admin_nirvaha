import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import { validateCreateYogaPoseInput } from '@/lib/validations/yoga';
import { findPublishedSetsUsingPose, requireAdminOrError } from '@/lib/yogaServer';
import type { YogaPose, YogaPublicationStatus } from '@/types/yoga';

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
    const docRef = adminDb.collection('yoga_poses').doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return apiError(`Yoga pose ${id} not found`, 404, ApiErrorCode.NOT_FOUND);
    }

    const existing = { ...(snap.data() as YogaPose), id: snap.id };

    let body: { action?: string } = {};
    try {
      body = (await req.json()) as { action?: string };
    } catch {
      // Defaults to publish if body is omitted
    }

    const action = body?.action || 'publish';
    if (!['publish', 'unpublish', 'archive'].includes(action)) {
      return apiError('Action must be publish, unpublish, or archive.', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    let targetStatus: YogaPublicationStatus = 'published';
    if (action === 'unpublish') targetStatus = 'draft';
    if (action === 'archive') targetStatus = 'archived';

    if (targetStatus === 'published') {
      const check = validateCreateYogaPoseInput({ ...existing, publicationStatus: 'published' });
      if (!check.isValid) {
        return apiError(
          check.errors[0] || 'Pose cannot be published with incomplete required fields.',
          400,
          ApiErrorCode.VALIDATION_ERROR,
          { errors: check.errors }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const actor = guard.auth.email || guard.auth.uid || 'admin';
    await docRef.update({
      publicationStatus: targetStatus,
      updatedAt: nowIso,
      updatedBy: actor,
    });

    const affectedPublishedSets =
      targetStatus !== 'published' ? await findPublishedSetsUsingPose(adminDb, id) : [];

    const updatedSnap = await docRef.get();
    return apiSuccess({
      ...(updatedSnap.data() as YogaPose),
      id,
      affectedPublishedSets,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
