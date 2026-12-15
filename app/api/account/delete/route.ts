import { NextRequest } from 'next/server';
import { adminDb } from '@/services/firebase/admin';
import { verifyUserRequest } from '@/lib/auth';
import { apiError, apiSuccess, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import type { EventBooking } from '@/types/bookings';

export const runtime = 'nodejs';

/**
 * POST /api/account/delete
 * Server-side cleanup executed before client Firebase Auth account deletion:
 * - Cancels/deletes user's event bookings and restores seat capacity cleanly
 * - Deletes user-owned yoga_sessions, booking_locks, and spacePosts
 */
export async function POST(req: NextRequest) {
  try {
    const db = adminDb;
    if (!db) {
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

    // 1. Delete user bookings and atomically decrement capacity on active future events
    const bookingsSnap = await db.collection('bookings').where('userId', '==', uid).get();
    for (const bookingDoc of bookingsSnap.docs) {
      const booking = bookingDoc.data() as EventBooking;
      await db.runTransaction(async (tx) => {
        const eventRef = db.collection('events').doc(booking.eventId);
        const eventDoc = await tx.get(eventRef);
        const lockRef = db.collection('booking_locks').doc(`${booking.eventId}_${uid}`);

        if (booking.status === 'confirmed' && eventDoc.exists) {
          const eventData = eventDoc.data() as {
            attendeeCount?: number;
            confirmedBookingsCount?: number;
          };
          tx.update(eventRef, {
            attendeeCount: Math.max(
              0,
              (eventData.attendeeCount || 0) - (booking.participantCount || 1)
            ),
            confirmedBookingsCount: Math.max(0, (eventData.confirmedBookingsCount || 0) - 1),
            updatedAt: new Date().toISOString(),
          });
        }
        tx.delete(lockRef);
        tx.delete(bookingDoc.ref);
      });
    }

    // 2. Delete user-owned top-level records in chunked batches (max 400 per commit)
    const refsToDelete: FirebaseFirestore.DocumentReference[] = [];
    const [sessionsSnap, postsSnap] = await Promise.all([
      db.collection('yoga_sessions').where('userId', '==', uid).get(),
      db.collection('spacePosts').where('authorId', '==', uid).get(),
    ]);
    sessionsSnap.docs.forEach((d) => refsToDelete.push(d.ref));
    postsSnap.docs.forEach((d) => refsToDelete.push(d.ref));

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const batch = db.batch();
      refsToDelete.slice(i, i + 400).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    return apiSuccess({
      purgedBookings: bookingsSnap.size,
      purgedRecords: refsToDelete.length,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
