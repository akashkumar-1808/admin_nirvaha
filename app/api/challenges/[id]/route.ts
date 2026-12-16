import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { verifyAdminRequest } from '@/lib/auth';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PUT(req: NextRequest, context: RouteContext) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const authResult = await verifyAdminRequest(req);
    if (!authResult.authorized) {
      return apiError(
        authResult.error || 'Admin authorization required',
        authResult.status || 403,
        authResult.status === 401 ? ApiErrorCode.UNAUTHORIZED : ApiErrorCode.FORBIDDEN
      );
    }

    const { id } = await context.params;
    const ref = adminDb.collection('challenges').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return apiError('Challenge not found', 404, ApiErrorCode.NOT_FOUND);
    }

    const body = await req.json().catch(() => ({}));
    const existing = snap.data() as any;

    const updates: Record<string, any> = {
      updatedAt: new Date().toISOString(),
    };

    if (typeof body.title === 'string' && body.title.trim().length >= 3) {
      updates.title = body.title.trim();
    }
    if (typeof body.description === 'string' && body.description.trim().length >= 5) {
      updates.description = body.description.trim();
    }
    if (body.goalCount !== undefined) {
      updates.goalCount = Math.max(1, Math.round(Number(body.goalCount)));
    }
    if (typeof body.goalType === 'string') {
      updates.goalType = body.goalType.trim();
    }
    if (body.durationDays !== undefined) {
      updates.durationDays = Math.max(1, Math.round(Number(body.durationDays)));
    }
    if (body.startDate !== undefined) {
      updates.startDate = body.startDate ? String(body.startDate) : null;
    }
    if (body.endDate !== undefined) {
      updates.endDate = body.endDate ? String(body.endDate) : null;
    }
    if (typeof body.instructions === 'string') {
      updates.instructions = body.instructions.trim();
    }
    if (typeof body.completionCriteria === 'string') {
      updates.completionCriteria = body.completionCriteria.trim();
    }
    if (body.badgeId !== undefined) {
      updates.badgeId = body.badgeId ? String(body.badgeId).trim() : null;
    }
    if (['draft', 'published', 'archived'].includes(body.publicationStatus)) {
      updates.publicationStatus = body.publicationStatus;
    }

    const nextStart = updates.startDate !== undefined ? updates.startDate : existing.startDate;
    const nextEnd = updates.endDate !== undefined ? updates.endDate : existing.endDate;
    if (nextStart && nextEnd && new Date(nextStart).getTime() > new Date(nextEnd).getTime()) {
      return apiError('Start date cannot be after end date', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    await ref.update(updates);
    const updatedSnap = await ref.get();
    return apiSuccess({ id: updatedSnap.id, ...updatedSnap.data() }, 200, 'Challenge updated');
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const authResult = await verifyAdminRequest(req);
    if (!authResult.authorized) {
      return apiError(
        authResult.error || 'Admin authorization required',
        authResult.status || 403,
        authResult.status === 401 ? ApiErrorCode.UNAUTHORIZED : ApiErrorCode.FORBIDDEN
      );
    }

    const { id } = await context.params;
    const ref = adminDb.collection('challenges').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return apiError('Challenge not found', 404, ApiErrorCode.NOT_FOUND);
    }

    await ref.delete();
    return apiSuccess({ id }, 200, 'Challenge deleted');
  } catch (error) {
    return handleApiError(error);
  }
}
