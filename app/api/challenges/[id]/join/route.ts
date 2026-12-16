import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { verifyUserRequest } from '@/lib/auth';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/challenges/[id]/join
 * Authenticated user joins an active, non-expired published challenge.
 * Idempotent: returns existing participation if already joined.
 */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const authResult = await verifyUserRequest(req);
    if (!authResult.authorized || !authResult.uid) {
      return apiError(
        authResult.error || 'Authentication required',
        authResult.status || 401,
        ApiErrorCode.UNAUTHORIZED
      );
    }

    const { id: challengeId } = await context.params;
    const uid = authResult.uid;

    const challengeSnap = await adminDb.collection('challenges').doc(challengeId).get();
    if (!challengeSnap.exists) {
      return apiError('Challenge not found', 404, ApiErrorCode.NOT_FOUND);
    }

    const challenge = challengeSnap.data() as any;
    if (challenge.publicationStatus !== 'published') {
      return apiError('This challenge is not open for participation', 400, ApiErrorCode.BAD_REQUEST);
    }

    const nowMs = Date.now();
    if (challenge.endDate && new Date(challenge.endDate).getTime() < nowMs) {
      return apiError('This challenge has already ended', 400, ApiErrorCode.BAD_REQUEST);
    }
    if (challenge.startDate && new Date(challenge.startDate).getTime() > nowMs) {
      return apiError('This challenge has not started yet', 400, ApiErrorCode.BAD_REQUEST);
    }

    const participationRef = adminDb
      .collection('users')
      .doc(uid)
      .collection('challengeProgress')
      .doc(challengeId);

    const existingSnap = await participationRef.get();
    if (existingSnap.exists) {
      return apiSuccess(existingSnap.data(), 200, 'Already participating in challenge');
    }

    const nowIso = new Date().toISOString();
    const record = {
      challengeId,
      userId: uid,
      joinedAt: nowIso,
      progressCount: 0,
      goalCount: Number(challenge.goalCount || 1),
      completedActivityKeys: [],
      completedDays: [],
      status: 'in_progress',
      completedAt: null,
      badgeAwarded: false,
      updatedAt: nowIso,
    };

    await participationRef.set(record);
    return apiSuccess(record, 201, 'Joined challenge');
  } catch (error) {
    return handleApiError(error);
  }
}
