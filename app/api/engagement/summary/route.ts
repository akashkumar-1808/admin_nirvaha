import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { verifyUserRequest } from '@/lib/auth';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import { DEFAULT_BADGE_CATALOG, BadgeDefinition } from '@/lib/engagementEngine';

/**
 * GET /api/engagement/summary
 * Returns the authenticated user's content progress, earned badges,
 * badge catalog, published challenges with user progress, and approved coupons.
 */
export async function GET(req: NextRequest) {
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

    const uid = authResult.uid;

    const [summarySnap, badgeSnap, challengesSnap, participationSnap, couponsSnap, redemptionsSnap] =
      await Promise.all([
        adminDb.collection('users').doc(uid).collection('engagementSummary').doc('main').get(),
        adminDb.collection('badge_definitions').get(),
        adminDb.collection('challenges').where('publicationStatus', '==', 'published').get(),
        adminDb.collection('users').doc(uid).collection('challengeProgress').get(),
        adminDb.collection('coupons').where('isActive', '==', true).get(),
        adminDb.collection('coupon_redemptions').where('userId', '==', uid).get(),
      ]);

    const summary = summarySnap.exists
      ? summarySnap.data()
      : {
          progressMap: {},
          badges: {},
          activeDays: [],
          totalCompletedCount: 0,
          updatedAt: new Date().toISOString(),
        };

    const badgeMap = new Map<string, BadgeDefinition>();
    for (const b of DEFAULT_BADGE_CATALOG) badgeMap.set(b.id, b);
    badgeSnap.forEach((docSnap) => {
      const data = docSnap.data() as BadgeDefinition;
      if (data?.id) badgeMap.set(data.id, data);
    });

    const participationByChallenge: Record<string, any> = {};
    participationSnap.forEach((d) => {
      participationByChallenge[d.id] = d.data();
    });

    const challenges = challengesSnap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
      participation: participationByChallenge[d.id] || null,
    }));

    const redeemedIds = new Set(redemptionsSnap.docs.map((d) => d.data()?.couponId));
    const coupons = couponsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        isRedeemed: redeemedIds.has(d.id),
      };
    });

    return apiSuccess({
      summary,
      badgeCatalog: Array.from(badgeMap.values()).filter((b) => b.isActive),
      challenges,
      coupons,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
