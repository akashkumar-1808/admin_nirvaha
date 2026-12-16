import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { verifyAdminRequest, verifyUserRequest } from '@/lib/auth';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';

const VALID_GOAL_TYPES = new Set([
  'any_activity',
  'meditation',
  'yoga',
  'breathing',
  'distinct_days',
]);

export async function GET(req: NextRequest) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const authResult = await verifyUserRequest(req);
    const isAdmin = authResult.authorized && authResult.isAdmin;
    const includeAll = isAdmin && req.nextUrl.searchParams.get('all') === 'true';

    const snap = includeAll
      ? await adminDb.collection('challenges').orderBy('createdAt', 'desc').get()
      : await adminDb
          .collection('challenges')
          .where('publicationStatus', '==', 'published')
          .get();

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

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return apiError('Invalid JSON request body', 400, ApiErrorCode.BAD_REQUEST);
    }

    const title = String(body.title || '').trim();
    const description = String(body.description || '').trim();
    const goalCount = Math.max(1, Math.round(Number(body.goalCount || 1)));
    const goalType = String(body.goalType || 'any_activity').trim();
    const durationDays = Math.max(1, Math.round(Number(body.durationDays || goalCount)));
    const startDate = body.startDate ? String(body.startDate).trim() : null;
    const endDate = body.endDate ? String(body.endDate).trim() : null;
    const instructions = String(body.instructions || '').trim();
    const completionCriteria = String(body.completionCriteria || '').trim();
    const badgeId = body.badgeId ? String(body.badgeId).trim() : null;
    const publicationStatus = ['draft', 'published', 'archived'].includes(body.publicationStatus)
      ? body.publicationStatus
      : 'draft';

    if (title.length < 3 || description.length < 5) {
      return apiError(
        'Challenge title (>=3 chars) and description (>=5 chars) are required',
        400,
        ApiErrorCode.VALIDATION_ERROR
      );
    }

    if (!VALID_GOAL_TYPES.has(goalType)) {
      return apiError('Invalid challenge goalType', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    if (startDate && endDate && new Date(startDate).getTime() > new Date(endDate).getTime()) {
      return apiError('Start date cannot be after end date', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    const nowIso = new Date().toISOString();
    const ref = adminDb.collection('challenges').doc();
    const docData = {
      id: ref.id,
      title,
      description,
      goalCount,
      goalType,
      durationDays,
      startDate,
      endDate,
      instructions: instructions || `Complete ${goalCount} qualifying practice(s).`,
      completionCriteria:
        completionCriteria || `Reach ${goalCount} verified completion(s) within the challenge window.`,
      badgeId,
      publicationStatus,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await ref.set(docData);
    return apiSuccess(docData, 201, 'Challenge created');
  } catch (error) {
    return handleApiError(error);
  }
}
