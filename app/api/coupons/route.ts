import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { verifyAdminRequest, verifyUserRequest } from '@/lib/auth';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';

export async function GET(req: NextRequest) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const authResult = await verifyUserRequest(req);
    const isAdmin = authResult.authorized && authResult.isAdmin;
    const includeAll = isAdmin && req.nextUrl.searchParams.get('all') === 'true';

    const snap = includeAll
      ? await adminDb.collection('coupons').orderBy('createdAt', 'desc').get()
      : await adminDb.collection('coupons').where('isActive', '==', true).get();

    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return apiSuccess(items);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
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

    const body = await req.json().catch(() => ({}));
    const title = String(body.title || '').trim();
    const description = String(body.description || '').trim();
    const code = String(body.code || '').trim().toUpperCase();
    const validFrom = body.validFrom ? String(body.validFrom).trim() : null;
    const expiresAt = String(body.expiresAt || '').trim();
    const eligibilityRule = ['none', 'badge_required', 'challenge_completed'].includes(
      body.eligibilityRule
    )
      ? body.eligibilityRule
      : 'none';
    const requiredBadgeId = body.requiredBadgeId ? String(body.requiredBadgeId).trim() : null;
    const requiredChallengeId = body.requiredChallengeId
      ? String(body.requiredChallengeId).trim()
      : null;
    const instructions = String(body.instructions || '').trim();
    const isActive = body.isActive !== false;

    if (title.length < 3 || code.length < 3 || !expiresAt) {
      return apiError(
        'Coupon title, code, and expiresAt are required',
        400,
        ApiErrorCode.VALIDATION_ERROR
      );
    }

    const nowIso = new Date().toISOString();
    const ref = adminDb.collection('coupons').doc();
    const docData = {
      id: ref.id,
      title,
      description: description || title,
      code,
      validFrom,
      expiresAt,
      eligibilityRule,
      requiredBadgeId,
      requiredChallengeId,
      instructions: instructions || 'Present this code at checkout or partner desk.',
      isActive,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await ref.set(docData);
    return apiSuccess(docData, 201, 'Coupon created');
  } catch (error) {
    return handleApiError(error);
  }
}
