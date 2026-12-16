import { NextRequest, NextResponse } from 'next/server';
import { adminMessaging } from '@/services/firebase/admin';
import { verifyAdminRequest } from '@/lib/auth';

export const runtime = 'nodejs';

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!adminMessaging) {
      return NextResponse.json(
        { success: false, error: 'Firebase Admin SDK not initialized. Verify server environment variables.' },
        { status: 500 }
      );
    }

    const authResult = await verifyAdminRequest(req);
    if (!authResult.authorized) {
      return NextResponse.json(
        { success: false, error: authResult.error || 'You are not authorized to send notifications' },
        { status: authResult.status || 403 }
      );
    }

    const email = authResult.email || authResult.uid || 'admin';

    // Parse and validate push notification payload
    const bodyPayload = await req.json();
    const { title, body, imageUrl, topic, priority, deepLink } = bodyPayload || {};

    if (!title || typeof title !== 'string' || !title.trim() || title.trim().length > 140) {
      return NextResponse.json(
        { success: false, error: 'Message Title is required (max 140 characters).' },
        { status: 400 }
      );
    }
    if (!body || typeof body !== 'string' || !body.trim() || body.trim().length > 500) {
      return NextResponse.json(
        { success: false, error: 'Message Body is required (max 500 characters).' },
        { status: 400 }
      );
    }
    if (!topic || typeof topic !== 'string' || !topic.trim() || !/^[a-zA-Z0-9-_.~%]{1,80}$/.test(topic.trim())) {
      return NextResponse.json(
        { success: false, error: 'A valid Target Topic destination is required.' },
        { status: 400 }
      );
    }

    if (imageUrl && typeof imageUrl === 'string' && imageUrl.trim() && !isSafeHttpUrl(imageUrl.trim())) {
      return NextResponse.json(
        { success: false, error: 'Notification imageUrl must be a valid HTTP(S) URL.' },
        { status: 400 }
      );
    }

    if (
      deepLink &&
      typeof deepLink === 'string' &&
      deepLink.trim() &&
      !/^(nirvahaapp:\/\/|nirvaha:\/\/|\/)/i.test(deepLink.trim())
    ) {
      return NextResponse.json(
        { success: false, error: 'Invalid deepLink format.' },
        { status: 400 }
      );
    }

    // Build message payload for Firebase Cloud Messaging
    console.log(`✉️ Dispatching live push: "${title.trim()}" to topic "${topic.trim()}" by admin "${email}"`);

    const message: any = {
      notification: {
        title: title.trim(),
        body: body.trim(),
      },
      android: {
        priority: priority === 'high' ? 'high' : 'normal',
        notification: {
          channelId: 'nirvaha_general_broadcast',
        }
      },
      apns: {
        payload: {
          aps: {
            'mutable-content': imageUrl ? 1 : 0,
            sound: 'default',
          }
        }
      },
      data: {},
      topic: topic.trim(),
    };

    // Attach rich media images to platforms if specified
    if (imageUrl && imageUrl.trim()) {
      message.android.notification.imageUrl = imageUrl.trim();
      message.apns.fcmOptions = {
        imageUrl: imageUrl.trim(),
      };
      message.notification.imageUrl = imageUrl.trim();
    }

    // Attach deep links to payload data
    if (deepLink && deepLink.trim()) {
      message.data.deepLink = deepLink.trim();
    }

    // Deliver through live Firebase Cloud Messaging API
    const messageId = await adminMessaging.send(message);
    console.log(`✅ Push successfully delivered to Firebase. Message ID: ${messageId}`);
    
    return NextResponse.json({
      success: true,
      messageId,
    });

  } catch (error: any) {
    console.error('Error dispatching topic message:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to dispatch push notification' },
      { status: 500 }
    );
  }
}
