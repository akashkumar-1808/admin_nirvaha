import { NextRequest } from 'next/server';
import { apiSuccess, apiError, handleApiError, ApiErrorCode } from '@/lib/apiResponse';
import { requireAdminOrError } from '@/lib/yogaServer';
import { deleteYogaStorageObject } from '@/lib/yogaStorage';

export async function POST(req: NextRequest) {
  try {
    const guard = await requireAdminOrError(req);
    if (!guard.ok) return guard.response;

    let body: { storagePath?: string };
    try {
      body = (await req.json()) as { storagePath?: string };
    } catch {
      return apiError('Invalid JSON request body', 400, ApiErrorCode.BAD_REQUEST);
    }

    const storagePath = typeof body?.storagePath === 'string' ? body.storagePath.trim() : '';
    if (!storagePath || !storagePath.startsWith('yoga/')) {
      return apiError('A valid yoga/ Storage path is required.', 400, ApiErrorCode.VALIDATION_ERROR);
    }

    const deleted = await deleteYogaStorageObject(storagePath);
    return apiSuccess({ storagePath, deleted });
  } catch (error) {
    return handleApiError(error);
  }
}
