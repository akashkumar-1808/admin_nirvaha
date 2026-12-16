import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { verifyUserRequest } from '@/lib/auth';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/coupons/[id]/redeem
 * Trusted transactional coupon redemption.
 * Prevents expired, inactive, ineligible, or duplicate redemptions.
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

    const { id: couponId } = await context.params;
    const uid = authResult.uid;

    const couponRef = adminDb.collection('coupons').doc(couponId);
    const redemptionRef = adminDb.collection('coupon_redemptions').doc(`${couponId}_${uid}`);

    const outcome = await adminDb.runTransaction(async (tx) => {
      const [couponSnap, redemptionSnap] = await Promise.all([
        tx.get(couponRef),
        tx.get(redemptionRef),
      ]);

      if (!couponSnap.exists) {
        return { error: 'Offer not found', status: 404, code: ApiErrorCode.NOT_FOUND };
      }

      const coupon = couponSnap.data() as any;
      if (!coupon.isActive) {
        return {
          error: 'This offer is currently inactive',
          status: 400,
          code: ApiErrorCode.BAD_REQUEST,
        };
      }

      const nowMs = Date.now();
      if (coupon.validFrom && new Date(coupon.validFrom).getTime() > nowMs) {
        return {
          error: 'This offer is not valid yet',
          status: 400,
          code: ApiErrorCode.BAD_REQUEST,
        };
      }
      if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < nowMs) {
        return {
          error: 'This offer has expired',
          status: 400,
          code: ApiErrorCode.BAD_REQUEST,
        };
      }

      if (redemptionSnap.exists) {
        return {
          error: 'You have already redeemed this offer',
          status: 409,
          code: ApiErrorCode.BAD_REQUEST,
        };
      }

      // Check backend eligibility rules
      if (coupon.eligibilityRule === 'badge_required' && coupon.requiredBadgeId) {
        const badgeSnap = await tx.get(
          adminDb!.collection('users').doc(uid).collection('badges').doc(coupon.requiredBadgeId)
        );
        if (!badgeSnap.exists) {
          return {
            error: 'Earn the required badge first to unlock this offer',
            status: 403,
            code: ApiErrorCode.FORBIDDEN,
          };
        }
      }

      if (coupon.eligibilityRule === 'challenge_completed' && coupon.requiredChallengeId) {
        const challengeSnap = await tx.get(
          adminDb!
            .collection('users')
            .doc(uid)
            .collection('challengeProgress')
            .doc(coupon.requiredChallengeId)
        );
        const cData = challengeSnap.exists ? (challengeSnap.data() as any) : null;
        if (!cData || cData.status !== 'completed') {
          return {
            error: 'Complete the required challenge first to unlock this offer',
            status: 403,
            code: ApiErrorCode.FORBIDDEN,
          };
        }
      }

      const record = {
        id: redemptionRef.id,
        couponId,
        userId: uid,
        code: coupon.code,
        redeemedAt: new Date().toISOString(),
      };
      tx.set(redemptionRef, record);

      return { record };
    });

    if ('error' in outcome) {
      return apiError(outcome.error!, outcome.status!, outcome.code);
    }

    return apiSuccess(outcome.record, 200, 'Offer redeemed successfully');
  } catch (error) {
    return handleApiError(error);
  }
}
