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
    const ref = adminDb.collection('coupons').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return apiError('Coupon not found', 404, ApiErrorCode.NOT_FOUND);
    }

    const body = await req.json().catch(() => ({}));
    const updates: Record<string, any> = { updatedAt: new Date().toISOString() };

    if (typeof body.title === 'string' && body.title.trim().length >= 3) {
      updates.title = body.title.trim();
    }
    if (typeof body.description === 'string') updates.description = body.description.trim();
    if (typeof body.code === 'string' && body.code.trim().length >= 3) {
      updates.code = body.code.trim().toUpperCase();
    }
    if (body.expiresAt) updates.expiresAt = String(body.expiresAt).trim();
    if (body.validFrom !== undefined) updates.validFrom = body.validFrom ? String(body.validFrom) : null;
    if (typeof body.isActive === 'boolean') updates.isActive = body.isActive;
    if (typeof body.instructions === 'string') updates.instructions = body.instructions.trim();
    if (['none', 'badge_required', 'challenge_completed'].includes(body.eligibilityRule)) {
      updates.eligibilityRule = body.eligibilityRule;
    }
    if (body.requiredBadgeId !== undefined) {
      updates.requiredBadgeId = body.requiredBadgeId ? String(body.requiredBadgeId) : null;
    }
    if (body.requiredChallengeId !== undefined) {
      updates.requiredChallengeId = body.requiredChallengeId
        ? String(body.requiredChallengeId)
        : null;
    }

    await ref.update(updates);
    const updatedSnap = await ref.get();
    return apiSuccess({ id: updatedSnap.id, ...updatedSnap.data() }, 200, 'Coupon updated');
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
    const ref = adminDb.collection('coupons').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return apiError('Coupon not found', 404, ApiErrorCode.NOT_FOUND);
    }

    await ref.delete();
    return apiSuccess({ id }, 200, 'Coupon deleted');
  } catch (error) {
    return handleApiError(error);
  }
}
