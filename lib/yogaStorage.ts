import { adminStorage } from '@/services/firebase/admin';

/**
 * Safely deletes a previously uploaded asset in Firebase Storage when a yoga
 * pose or set media asset is replaced or deleted. Ignores missing files and
 * refuses paths outside the dedicated `yoga/` prefix.
 */
export async function deleteYogaStorageObject(storagePath?: string | null): Promise<boolean> {
  if (!storagePath || typeof storagePath !== 'string') {
    return false;
  }

  const cleanPath = storagePath.trim();
  if (!cleanPath.startsWith('yoga/')) {
    console.warn(`Refused cleanup for non-yoga Storage path: ${cleanPath}`);
    return false;
  }

  if (!adminStorage) {
    return false;
  }

  try {
    const bucket = adminStorage.bucket();
    const file = bucket.file(cleanPath);
    await file.delete({ ignoreNotFound: true });
    return true;
  } catch (err: unknown) {
    const errObj = err && typeof err === 'object' ? (err as { code?: number; message?: string }) : {};
    // Do not fail database mutations if an external or already-deleted asset cannot be removed
    if (errObj.code === 404) {
      return false;
    }
    console.warn(`Storage cleanup warning for ${cleanPath}:`, errObj.message || err);
    return false;
  }
}
