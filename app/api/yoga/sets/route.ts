import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import {
  apiSuccess,
  apiPaginatedSuccess,
  apiError,
  handleApiError,
  ApiErrorCode,
} from '@/lib/apiResponse';
import { validateYogaSetInput } from '@/lib/validations/yoga';
import {
  getCallerAdminStatus,
  inspectSetPoseAvailability,
  requireAdminOrError,
} from '@/lib/yogaServer';
import type { YogaPracticeSet, YogaSetWithAvailability } from '@/types/yoga';

export async function GET(req: NextRequest) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get('status') || 'all';
    const difficultyParam = searchParams.get('difficulty');
    const searchParam = (searchParams.get('search') || '').toLowerCase().trim();
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const isAdmin = await getCallerAdminStatus(req);
    if (!isAdmin && statusParam !== 'all' && statusParam !== 'published') {
      return apiError(
        'Non-admin users cannot query unpublished practice sets',
        403,
        ApiErrorCode.FORBIDDEN
      );
    }

    const snapshot = !isAdmin
      ? await adminDb
          .collection('yoga_sets')
          .where('publicationStatus', '==', 'published')
          .get()
      : statusParam !== 'all'
        ? await adminDb
            .collection('yoga_sets')
            .where('publicationStatus', '==', statusParam)
            .get()
        : await adminDb.collection('yoga_sets').get();
    let sets: YogaPracticeSet[] = snapshot.docs.map((doc) => ({
      ...(doc.data() as YogaPracticeSet),
      id: doc.id,
    }));

    if (!isAdmin) {
      sets = sets.filter((s) => s.publicationStatus === 'published');
    } else if (statusParam !== 'all') {
      sets = sets.filter((s) => s.publicationStatus === statusParam);
    }

    if (difficultyParam && difficultyParam !== 'all') {
      sets = sets.filter((s) => s.difficulty === difficultyParam);
    }

    if (searchParam) {
      sets = sets.filter((s) => {
        const name = (s.name || '').toLowerCase();
        const purpose = (s.purpose || '').toLowerCase();
        const desc = (s.description || '').toLowerCase();
        return (
          name.includes(searchParam) ||
          purpose.includes(searchParam) ||
          desc.includes(searchParam)
        );
      });
    }

    sets.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    // Check referenced pose availability on paginated slice so reads stay minimal
    const total = sets.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const sliced = sets.slice(offset, offset + limit);

    const uniquePoseIds = Array.from(
      new Set(
        sliced.flatMap((s) => (Array.isArray(s.poses) ? s.poses.map((p) => p.poseId) : []))
      )
    );
    const publishedSet = new Set<string>();
    await Promise.all(
      uniquePoseIds.map(async (poseId) => {
        const poseSnap = await adminDb!.collection('yoga_poses').doc(poseId).get();
        if (poseSnap.exists && poseSnap.data()?.publicationStatus === 'published') {
          publishedSet.add(poseId);
        }
      })
    );

    const enriched: YogaSetWithAvailability[] = sliced.map((s) => {
      const unavailablePoseIds = (s.poses || [])
        .map((p) => p.poseId)
        .filter((pid) => !publishedSet.has(pid));
      return {
        ...s,
        unavailablePoseIds,
        hasUnavailablePoses: unavailablePoseIds.length > 0,
      };
    });

    const visible = isAdmin ? enriched : enriched.filter((s) => !s.hasUnavailablePoses);
    const effectiveTotal = isAdmin ? total : visible.length;
    const effectiveTotalPages = Math.max(1, Math.ceil(effectiveTotal / limit));

    return apiPaginatedSuccess(visible, {
      page,
      limit,
      total: effectiveTotal,
      totalPages: effectiveTotalPages,
      hasMore: isAdmin ? page < totalPages : false,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const guard = await requireAdminOrError(req);
    if (!guard.ok) return guard.response;

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return apiError('Invalid JSON request body', 400, ApiErrorCode.BAD_REQUEST);
    }

    const validation = validateYogaSetInput(rawBody);
    if (!validation.isValid || !validation.sanitized) {
      return apiError(
        validation.errors[0] || 'Practice set validation failed',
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
        'Cannot publish a practice set that includes unpublished or archived poses.',
        400,
        'UNAVAILABLE_POSES_IN_SET',
        { unavailablePoseIds }
      );
    }

    const nowIso = new Date().toISOString();
    const docRef = adminDb.collection('yoga_sets').doc();
    const actor = guard.auth.email || guard.auth.uid || 'admin';

    const setDoc: YogaPracticeSet = {
      id: docRef.id,
      ...sanitized,
      createdBy: actor,
      updatedBy: actor,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await docRef.set(setDoc);
    return apiSuccess(setDoc, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
