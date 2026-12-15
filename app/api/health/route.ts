import { NextRequest, NextResponse } from 'next/server';
import { adminApp, isFirebaseAdminConfigured } from '@/services/firebase/admin';
import { isFirebaseClientConfigured } from '@/services/firebase/client';
import { verifyAdminRequest } from '@/lib/auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const isClientConfigured = isFirebaseClientConfigured();
    const isAdminConfigured = isFirebaseAdminConfigured();
    const overallStatus = isClientConfigured && isAdminConfigured && adminApp ? 'healthy' : 'warning';

    const authResult = await verifyAdminRequest(req);
    if (!authResult.authorized) {
      return NextResponse.json({
        status: overallStatus,
        timestamp: new Date().toISOString(),
      });
    }

    const authorizedEmailsStr = process.env.AUTHORIZED_ADMIN_EMAILS || '';
    const authorizedEmailsCount = authorizedEmailsStr
      .split(',')
      .map((e) => e.trim())
      .filter((e) => e.length > 0).length;

    return NextResponse.json({
      status: overallStatus,
      timestamp: new Date().toISOString(),
      services: {
        firebaseClient: {
          configured: isClientConfigured,
          apiKey: Boolean(process.env.NEXT_PUBLIC_FIREBASE_API_KEY),
          authDomain: Boolean(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN),
          projectId: Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
        },
        firebaseAdmin: {
          configured: isAdminConfigured,
          appInitialized: Boolean(adminApp),
          projectId: Boolean(process.env.FIREBASE_PROJECT_ID),
          clientEmail: Boolean(process.env.FIREBASE_CLIENT_EMAIL),
          privateKey: Boolean(process.env.FIREBASE_PRIVATE_KEY),
        },
        authorization: {
          adminEmailsLoaded: authorizedEmailsCount,
        },
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Health check failed';
    return NextResponse.json(
      {
        status: 'error',
        error: message,
      },
      { status: 500 }
    );
  }
}
