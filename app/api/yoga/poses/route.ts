import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import {
  apiSuccess,
  apiPaginatedSuccess,
  apiError,
  handleApiError,
  ApiErrorCode,
} from '@/lib/apiResponse';
import { validateCreateYogaPoseInput } from '@/lib/validations/yoga';
import { getCallerAdminStatus, requireAdminOrError } from '@/lib/yogaServer';
import type { YogaPose } from '@/types/yoga';

export async function GET(req: NextRequest) {
  try {
    if (!adminDb) {
      return apiError('Firebase Admin SDK not initialized', 500, ApiErrorCode.INTERNAL_ERROR);
    }

    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get('status') || 'all';
    const categoryParam = searchParams.get('category');
    const difficultyParam = searchParams.get('difficulty');
    const searchParam = (searchParams.get('search') || '').toLowerCase().trim();
    const idsParam = searchParams.get('ids');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const isAdmin = await getCallerAdminStatus(req);
    if (!isAdmin && statusParam !== 'all' && statusParam !== 'published') {
      return apiError(
        'Non-admin users cannot query unpublished yoga poses',
        403,
        ApiErrorCode.FORBIDDEN
      );
    }

    const snapshot = !isAdmin
      ? await adminDb
          .collection('yoga_poses')
          .where('publicationStatus', '==', 'published')
          .get()
      : statusParam !== 'all'
        ? await adminDb
            .collection('yoga_poses')
            .where('publicationStatus', '==', statusParam)
            .get()
        : await adminDb.collection('yoga_poses').get();
    let poses: YogaPose[] = snapshot.docs.map((doc) => ({
      ...(doc.data() as YogaPose),
      id: doc.id,
    }));

    if (!isAdmin) {
      poses = poses.filter((pose) => pose.publicationStatus === 'published');
    } else if (statusParam !== 'all') {
      poses = poses.filter((pose) => pose.publicationStatus === statusParam);
    }

    if (idsParam) {
      const requestedIds = new Set(
        idsParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
      poses = poses.filter((pose) => requestedIds.has(pose.id));
    }

    if (categoryParam && categoryParam !== 'all') {
      poses = poses.filter((pose) => pose.category === categoryParam);
    }

    if (difficultyParam && difficultyParam !== 'all') {
      poses = poses.filter((pose) => pose.difficulty === difficultyParam);
    }

    if (searchParam) {
      poses = poses.filter((pose) => {
        const eng = (pose.englishName || '').toLowerCase();
        const sanskrit = (pose.sanskritName || '').toLowerCase();
        const desc = (pose.shortDescription || '').toLowerCase();
        return (
          eng.includes(searchParam) ||
          sanskrit.includes(searchParam) ||
          desc.includes(searchParam)
        );
      });
    }

    poses.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    const total = poses.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const paginated = poses.slice(offset, offset + limit);

    return apiPaginatedSuccess(paginated, {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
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

    const validation = validateCreateYogaPoseInput(rawBody);
    if (!validation.isValid || !validation.sanitized) {
      return apiError(
        validation.errors[0] || 'Yoga pose validation failed',
        400,
        ApiErrorCode.VALIDATION_ERROR,
        { errors: validation.errors }
      );
    }

    const sanitized = validation.sanitized;
    const nowIso = new Date().toISOString();
    const docRef = adminDb.collection('yoga_poses').doc();
    const actor = guard.auth.email || guard.auth.uid || 'admin';

    const poseDoc: YogaPose = {
      id: docRef.id,
      ...sanitized,
      createdBy: actor,
      updatedBy: actor,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await docRef.set(poseDoc);
    return apiSuccess(poseDoc, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
