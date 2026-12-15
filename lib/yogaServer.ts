import { NextRequest } from 'next/server';
import type { Firestore } from 'firebase-admin/firestore';
import { verifyAdminRequest, verifyUserRequest } from '@/lib/auth';
import { apiError, ApiErrorCode } from '@/lib/apiResponse';
import type { YogaPose, YogaSetPoseItem } from '@/types/yoga';

export async function requireAdminOrError(req: NextRequest) {
  const authResult = await verifyAdminRequest(req);
  if (!authResult.authorized) {
    return {
      ok: false as const,
      response: apiError(
        authResult.error || 'Admin authorization required',
        authResult.status || 403,
        authResult.status === 401 ? ApiErrorCode.UNAUTHORIZED : ApiErrorCode.FORBIDDEN
      ),
    };
  }
  return { ok: true as const, auth: authResult };
}

export async function getCallerAdminStatus(req: NextRequest): Promise<boolean> {
  const userAuth = await verifyUserRequest(req);
  return Boolean(userAuth.authorized && userAuth.isAdmin);
}

/**
 * Fetches all referenced pose documents for a practice set and detects any
 * deleted, missing, or unpublished pose IDs.
 */
export async function inspectSetPoseAvailability(
  db: Firestore,
  items: Array<Pick<YogaSetPoseItem, 'poseId'>>
): Promise<{
  poseMap: Record<string, YogaPose>;
  unavailablePoseIds: string[];
}> {
  const uniqueIds = Array.from(new Set(items.map((item) => item.poseId).filter(Boolean)));
  const poseMap: Record<string, YogaPose> = {};

  await Promise.all(
    uniqueIds.map(async (poseId) => {
      const snap = await db.collection('yoga_poses').doc(poseId).get();
      if (snap.exists) {
        poseMap[poseId] = { ...(snap.data() as YogaPose), id: snap.id };
      }
    })
  );

  const unavailablePoseIds = uniqueIds.filter((poseId) => {
    const pose = poseMap[poseId];
    return !pose || pose.publicationStatus !== 'published';
  });

  return { poseMap, unavailablePoseIds };
}

/**
 * Finds published practice sets that reference a specific pose ID so admins
 * are warned when unpublishing, archiving, or deleting a pose in active use.
 */
export async function findPublishedSetsUsingPose(
  db: Firestore,
  poseId: string
): Promise<Array<{ id: string; name: string }>> {
  const snapshot = await db
    .collection('yoga_sets')
    .where('publicationStatus', '==', 'published')
    .get();

  const impacted: Array<{ id: string; name: string }> = [];
  snapshot.docs.forEach((doc) => {
    const data = doc.data() as { name?: string; poses?: Array<{ poseId?: string }> };
    if (Array.isArray(data?.poses) && data.poses.some((p) => p?.poseId === poseId)) {
      impacted.push({ id: doc.id, name: data.name || doc.id });
    }
  });
  return impacted;
}
