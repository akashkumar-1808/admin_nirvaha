import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { verifyUserRequest } from '@/lib/auth';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import {
  DEFAULT_BADGE_CATALOG,
  EngagementContentType,
  meetsServerCompletionCriteria,
  safeDocId,
  BadgeDefinition,
} from '@/lib/engagementEngine';

const VALID_TYPES = new Set<EngagementContentType>([
  'audio',
  'video',
  'yoga',
  'meditation',
  'breathing',
  'wisdom',
]);

/**
 * POST /api/engagement/progress
 * Authenticated endpoint to save playback position / completion,
 * verify completion criteria, award badges without duplicates,
 * and advance any active joined challenges.
 */
export async function POST(req: NextRequest) {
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

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return apiError('Invalid JSON request body', 400, ApiErrorCode.BAD_REQUEST);
    }

    const contentId = String(body.contentId || '').trim();
    const contentType = String(body.contentType || 'audio').trim() as EngagementContentType;
    const title = String(body.title || 'Wellbeing Practice').trim().slice(0, 140);
    const category = String(body.category || contentType).trim().slice(0, 64);
    const routePathname = String(body.routePathname || '/').trim().slice(0, 200);
    const routeParams =
      body.routeParams && typeof body.routeParams === 'object' ? body.routeParams : undefined;
    const positionSeconds = Math.max(0, Math.round(Number(body.positionSeconds || 0)));
    const durationSeconds = Math.max(0, Math.round(Number(body.durationSeconds || 0)));
    const explicitComplete = Boolean(body.explicitComplete);
    const didJustFinish = Boolean(body.didJustFinish);

    if (!contentId || !VALID_TYPES.has(contentType)) {
      return apiError('Valid contentId and contentType are required', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    const uid = authResult.uid;
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = nowIso.slice(0, 10);

    // Load badge catalog (admin-configured badges merged with defaults)
    const badgeSnap = await adminDb.collection('badge_definitions').get();
    const badgeMap = new Map<string, BadgeDefinition>();
    for (const b of DEFAULT_BADGE_CATALOG) badgeMap.set(b.id, b);
    badgeSnap.forEach((docSnap) => {
      const data = docSnap.data() as BadgeDefinition;
      if (data && data.id) badgeMap.set(data.id, data);
    });
    const badgeCatalog = Array.from(badgeMap.values());

    const summaryRef = adminDb.collection('users').doc(uid).collection('engagementSummary').doc('main');
    const progressDocRef = adminDb
      .collection('users')
      .doc(uid)
      .collection('contentProgress')
      .doc(safeDocId(contentId));

    const result = await adminDb.runTransaction(async (tx) => {
      const [summarySnap, progressSnap] = await Promise.all([
        tx.get(summaryRef),
        tx.get(progressDocRef),
      ]);

      const prevSummary = summarySnap.exists
        ? (summarySnap.data() as any)
        : { progressMap: {}, badges: {}, activeDays: [], totalCompletedCount: 0 };

      const prevRecord = progressSnap.exists
        ? (progressSnap.data() as any)
        : prevSummary.progressMap?.[contentId] || null;

      const effectiveDuration = durationSeconds || Number(prevRecord?.durationSeconds || 0);
      const qualifiedComplete = meetsServerCompletionCriteria({
        contentType,
        positionSeconds,
        durationSeconds: effectiveDuration,
        explicitComplete,
        didJustFinish,
      });

      const wasAlreadyCompleted = prevRecord?.status === 'completed';
      const nextStatus = wasAlreadyCompleted || qualifiedComplete ? 'completed' : 'in_progress';
      const newlyCompleted = !wasAlreadyCompleted && nextStatus === 'completed';

      const progressPercent =
        nextStatus === 'completed'
          ? 100
          : effectiveDuration > 0
          ? Math.min(99, Math.max(0, Math.round((positionSeconds / effectiveDuration) * 100)))
          : 0;

      const prevDays: string[] = Array.isArray(prevRecord?.completedDays) ? prevRecord.completedDays : [];
      const nextCompletedDays =
        qualifiedComplete && !prevDays.includes(dayKey) ? [...prevDays, dayKey] : prevDays;

      const updatedRecord = {
        contentId,
        contentType,
        title,
        category,
        routePathname,
        ...(routeParams ? { routeParams } : {}),
        positionSeconds: nextStatus === 'completed' && didJustFinish ? 0 : positionSeconds,
        durationSeconds: effectiveDuration,
        progressPercent,
        status: nextStatus,
        completedAt: prevRecord?.completedAt || (nextStatus === 'completed' ? nowIso : null),
        completedDays: nextCompletedDays,
        lastPositionSavedAt: nowIso,
        updatedAt: nowIso,
      };

      const nextProgressMap = {
        ...(prevSummary.progressMap || {}),
        [contentId]: updatedRecord,
      };

      const prevActiveDays: string[] = Array.isArray(prevSummary.activeDays) ? prevSummary.activeDays : [];
      const nextActiveDays =
        qualifiedComplete && !prevActiveDays.includes(dayKey)
          ? [...prevActiveDays, dayKey]
          : prevActiveDays;

      const completedItems = Object.values(nextProgressMap).filter(
        (p: any) => p?.status === 'completed'
      ) as any[];

      const nextBadges: Record<string, any> = { ...(prevSummary.badges || {}) };
      const newlyEarnedBadges: any[] = [];

      for (const badge of badgeCatalog) {
        if (!badge.isActive) continue;
        if (nextBadges[badge.id]) continue;

        let earned = false;
        if (badge.criteriaType === 'first_activity') {
          earned = completedItems.length >= badge.threshold;
        } else if (badge.criteriaType === 'distinct_days') {
          earned = nextActiveDays.length >= badge.threshold;
        } else if (badge.criteriaType === 'distinct_items') {
          earned = completedItems.length >= badge.threshold;
        } else if (badge.criteriaType === 'category_first' && badge.targetCategory) {
          if (badge.targetCategory === 'meditation') {
            earned = completedItems.some(
              (item) => item.contentType === 'meditation' || item.contentType === 'audio'
            );
          } else {
            earned = completedItems.some((item) => item.contentType === badge.targetCategory);
          }
        }

        if (earned) {
          const award = {
            badgeId: badge.id,
            name: badge.name,
            description: badge.description,
            criteriaLabel: badge.criteriaLabel,
            icon: badge.icon,
            earnedAt: nowIso,
            sourceActivityId: contentId,
          };
          nextBadges[badge.id] = award;
          newlyEarnedBadges.push(award);

          const badgeAwardRef = adminDb!
            .collection('users')
            .doc(uid)
            .collection('badges')
            .doc(badge.id);
          tx.set(badgeAwardRef, award, { merge: true });
        }
      }

      const nextSummary = {
        progressMap: nextProgressMap,
        badges: nextBadges,
        activeDays: nextActiveDays,
        totalCompletedCount: completedItems.length,
        updatedAt: nowIso,
      };

      tx.set(progressDocRef, updatedRecord, { merge: true });
      tx.set(summaryRef, nextSummary, { merge: true });

      return {
        record: updatedRecord,
        summary: nextSummary,
        newlyCompleted,
        newlyEarnedBadges,
        qualifiedComplete,
      };
    });

    // If this activity qualified as a verified completion, advance any active joined challenges
    if (result.qualifiedComplete) {
      const participationSnap = await adminDb
        .collection('users')
        .doc(uid)
        .collection('challengeProgress')
        .where('status', '==', 'in_progress')
        .get();

      if (!participationSnap.empty) {
        const challengesSnap = await adminDb.collection('challenges').get();
        const challengeDefs = new Map<string, any>();
        challengesSnap.forEach((d) => challengeDefs.set(d.id, { id: d.id, ...d.data() }));

        for (const pDoc of participationSnap.docs) {
          const participation = pDoc.data();
          const def = challengeDefs.get(pDoc.id);
          if (!def || def.publicationStatus !== 'published') continue;
          if (def.endDate && new Date(def.endDate).getTime() < now.getTime()) continue;
          if (def.startDate && new Date(def.startDate).getTime() > now.getTime()) continue;

          // Check goalType match
          const matchesGoal =
            def.goalType === 'any_activity' ||
            def.goalType === 'distinct_days' ||
            (def.goalType === 'meditation' && (contentType === 'meditation' || contentType === 'audio')) ||
            def.goalType === contentType;

          if (!matchesGoal) continue;

          const activityKey = `${dayKey}:${contentId}`;
          const existingKeys: string[] = Array.isArray(participation.completedActivityKeys)
            ? participation.completedActivityKeys
            : [];
          const existingDays: string[] = Array.isArray(participation.completedDays)
            ? participation.completedDays
            : [];

          if (def.goalType === 'distinct_days') {
            if (existingDays.includes(dayKey)) continue;
          } else if (existingKeys.includes(activityKey)) {
            continue;
          }

          const nextKeys = [...existingKeys, activityKey];
          const nextDays = existingDays.includes(dayKey) ? existingDays : [...existingDays, dayKey];
          const nextProgress = def.goalType === 'distinct_days' ? nextDays.length : nextKeys.length;
          const isCompleted = nextProgress >= Number(def.goalCount || 1);

          await pDoc.ref.update({
            completedActivityKeys: nextKeys,
            completedDays: nextDays,
            progressCount: Math.min(Number(def.goalCount || 1), nextProgress),
            status: isCompleted ? 'completed' : 'in_progress',
            completedAt: isCompleted ? nowIso : null,
            updatedAt: nowIso,
          });

          // Award challenge badge if completed and not already awarded
          if (isCompleted && def.badgeId) {
            const badgeDef = badgeMap.get(def.badgeId);
            if (badgeDef && badgeDef.isActive && !result.summary.badges?.[badgeDef.id]) {
              const award = {
                badgeId: badgeDef.id,
                name: badgeDef.name,
                description: badgeDef.description,
                criteriaLabel: badgeDef.criteriaLabel,
                icon: badgeDef.icon,
                earnedAt: nowIso,
                sourceActivityId: `challenge:${def.id}`,
              };
              await adminDb
                .collection('users')
                .doc(uid)
                .collection('badges')
                .doc(badgeDef.id)
                .set(award, { merge: true });
              await summaryRef.set(
                { badges: { [badgeDef.id]: award }, updatedAt: nowIso },
                { merge: true }
              );
              result.summary.badges[badgeDef.id] = award;
              result.newlyEarnedBadges.push(award);
            }
          }
        }
      }
    }

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
