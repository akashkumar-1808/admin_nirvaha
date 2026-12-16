import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { verifyAdminRequest } from '@/lib/auth';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import { DEFAULT_BADGE_CATALOG, BadgeDefinition } from '@/lib/engagementEngine';

export async function GET() {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const snap = await adminDb.collection('badge_definitions').get();
    const badgeMap = new Map<string, BadgeDefinition>();
    for (const b of DEFAULT_BADGE_CATALOG) badgeMap.set(b.id, b);
    snap.forEach((docSnap) => {
      const data = docSnap.data() as BadgeDefinition;
      if (data?.id) badgeMap.set(data.id, data);
    });

    return apiSuccess(Array.from(badgeMap.values()));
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
    const id = String(body.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_');
    const name = String(body.name || '').trim();
    const description = String(body.description || '').trim();
    const criteriaLabel = String(body.criteriaLabel || '').trim();
    const criteriaType = String(body.criteriaType || 'challenge_completed').trim();
    const threshold = Math.max(1, Math.round(Number(body.threshold || 1)));
    const targetCategory = body.targetCategory ? String(body.targetCategory).trim() : undefined;
    const icon = String(body.icon || '✨').trim();
    const isActive = body.isActive !== false;

    if (!id || name.length < 2 || description.length < 4) {
      return apiError(
        'Badge id, name, and description are required',
        400,
        ApiErrorCode.VALIDATION_ERROR
      );
    }

    const payload: BadgeDefinition = {
      id,
      name,
      description,
      criteriaLabel: criteriaLabel || description,
      criteriaType: criteriaType as BadgeDefinition['criteriaType'],
      threshold,
      ...(targetCategory ? { targetCategory: targetCategory as any } : {}),
      icon,
      isActive,
    };

    await adminDb.collection('badge_definitions').doc(id).set(payload, { merge: true });
    return apiSuccess(payload, 200, 'Badge configuration saved');
  } catch (error) {
    return handleApiError(error);
  }
}
