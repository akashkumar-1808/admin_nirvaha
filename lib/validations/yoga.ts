import {
  YOGA_DIFFICULTIES,
  YOGA_POSE_CATEGORIES,
  YOGA_PUBLICATION_STATUSES,
  YOGA_MEDIA_CONSTRAINTS,
  calculateYogaSetTotalDuration,
  type YogaDifficulty,
  type YogaPoseCategory,
  type YogaPublicationStatus,
  type YogaMedia,
  type YogaSetPoseItem,
  type CreateYogaPoseInput,
} from '@/types/yoga';

export interface ValidationResult<T> {
  isValid: boolean;
  errors: string[];
  sanitized?: T;
}

export function toYogaSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'yoga-item';
}

export function isValidHttpUrl(str: unknown): boolean {
  if (typeof str !== 'string' || !str.trim()) return false;
  try {
    const parsed = new URL(str.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function asRecord(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
}

export function validateYogaMediaFile(file: {
  type?: string;
  size?: number;
  name?: string;
}): ValidationResult<{ mediaType: 'image' | 'gif'; mimeType: string }> {
  const errors: string[] = [];
  const mimeType = String(file.type || '').toLowerCase();
  const size = Number(file.size || 0);

  if (
    !YOGA_MEDIA_CONSTRAINTS.ALLOWED_MIME_TYPES.includes(
      mimeType as (typeof YOGA_MEDIA_CONSTRAINTS.ALLOWED_MIME_TYPES)[number]
    )
  ) {
    errors.push('Unsupported file type. Please upload JPEG, PNG, WebP, or GIF media.');
    return { isValid: false, errors };
  }

  const isGif = mimeType === 'image/gif';
  const maxBytes = isGif
    ? YOGA_MEDIA_CONSTRAINTS.MAX_GIF_BYTES
    : YOGA_MEDIA_CONSTRAINTS.MAX_IMAGE_BYTES;

  if (!Number.isFinite(size) || size <= 0) {
    errors.push('Selected media file appears to be empty.');
  } else if (size > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    errors.push(
      isGif
        ? `GIF size exceeds ${limitMb} MB limit. Please optimize dimensions or frame count.`
        : `Image size exceeds ${limitMb} MB limit. Prefer compressed WebP or JPEG.`
    );
  }

  return {
    isValid: errors.length === 0,
    errors,
    sanitized:
      errors.length === 0
        ? { mediaType: isGif ? 'gif' : 'image', mimeType }
        : undefined,
  };
}

export function sanitizeYogaMedia(rawInput: unknown, required = true): {
  isValid: boolean;
  errors: string[];
  media: YogaMedia;
} {
  const raw = asRecord(rawInput);
  const errors: string[] = [];
  const imageUrl = typeof raw.imageUrl === 'string' ? raw.imageUrl.trim() : '';
  const storagePath = typeof raw.storagePath === 'string' ? raw.storagePath.trim() : '';

  if (required && !isValidHttpUrl(imageUrl)) {
    errors.push('Demonstration image or GIF URL must be a valid HTTP(S) Firebase Storage URL.');
  } else if (imageUrl && !isValidHttpUrl(imageUrl)) {
    errors.push('Media URL must be a valid HTTP(S) URL.');
  }

  if (storagePath && !storagePath.startsWith('yoga/')) {
    errors.push('Storage path must reside within the yoga/ folder.');
  }

  const rawMime = typeof raw.mimeType === 'string' ? raw.mimeType.trim().toLowerCase() : '';
  const inferredGif =
    raw.mediaType === 'gif' ||
    rawMime === 'image/gif' ||
    /\.gif(\?|$)/i.test(imageUrl);

  const mediaType: 'image' | 'gif' = inferredGif ? 'gif' : 'image';
  const mimeType = rawMime || (inferredGif ? 'image/gif' : 'image/webp');
  const fileSizeBytes = Number.isFinite(Number(raw.fileSizeBytes))
    ? Math.max(0, Math.round(Number(raw.fileSizeBytes)))
    : 0;
  const maxBytes =
    mediaType === 'gif'
      ? YOGA_MEDIA_CONSTRAINTS.MAX_GIF_BYTES
      : YOGA_MEDIA_CONSTRAINTS.MAX_IMAGE_BYTES;

  if (fileSizeBytes > maxBytes) {
    errors.push('Uploaded media exceeds allowed size constraints.');
  }

  return {
    isValid: errors.length === 0,
    errors,
    media: {
      imageUrl,
      storagePath,
      mediaType,
      mimeType,
      fileName: typeof raw.fileName === 'string' ? raw.fileName.trim() : '',
      fileSizeBytes,
    },
  };
}

export interface SanitizedYogaPosePayload extends Omit<CreateYogaPoseInput, 'publicationStatus' | 'sanskritName' | 'breathingInstructions' | 'safetyNotes'> {
  sanskritName: string;
  slug: string;
  breathingInstructions: string;
  safetyNotes: string;
  publicationStatus: YogaPublicationStatus;
}

export function validateCreateYogaPoseInput(rawInput: unknown): ValidationResult<SanitizedYogaPosePayload> {
  const raw = asRecord(rawInput);
  const errors: string[] = [];

  const englishName = typeof raw?.englishName === 'string' ? raw.englishName.trim() : '';
  if (englishName.length < 2 || englishName.length > 120) {
    errors.push('English name must be between 2 and 120 characters.');
  }

  const sanskritName = typeof raw?.sanskritName === 'string' ? raw.sanskritName.trim() : '';
  if (sanskritName.length > 120) {
    errors.push('Sanskrit name must be at most 120 characters.');
  }

  const shortDescription = typeof raw?.shortDescription === 'string' ? raw.shortDescription.trim() : '';
  if (shortDescription.length < 5 || shortDescription.length > 400) {
    errors.push('Short description must be between 5 and 400 characters.');
  }

  const detailedInstructions =
    typeof raw?.detailedInstructions === 'string' ? raw.detailedInstructions.trim() : '';
  if (detailedInstructions.length < 10) {
    errors.push('Detailed instructions must be at least 10 characters.');
  }

  const difficulty = raw?.difficulty as YogaDifficulty;
  if (!YOGA_DIFFICULTIES.includes(difficulty)) {
    errors.push(`Difficulty must be one of: ${YOGA_DIFFICULTIES.join(', ')}.`);
  }

  const category = raw?.category as YogaPoseCategory;
  if (!YOGA_POSE_CATEGORIES.includes(category)) {
    errors.push(`Category must be one of: ${YOGA_POSE_CATEGORIES.join(', ')}.`);
  }

  const durationSeconds = Math.round(Number(raw?.durationSeconds));
  if (!Number.isFinite(durationSeconds) || durationSeconds < 5 || durationSeconds > 3600) {
    errors.push('Duration in seconds must be between 5 and 3600 seconds.');
  }

  const breathingInstructions =
    typeof raw?.breathingInstructions === 'string' ? raw.breathingInstructions.trim() : '';
  const safetyNotes = typeof raw.safetyNotes === 'string' ? raw.safetyNotes.trim() : '';

  const publicationStatus: YogaPublicationStatus = (
    typeof raw.publicationStatus === 'string' ? raw.publicationStatus : 'draft'
  ) as YogaPublicationStatus;
  if (!YOGA_PUBLICATION_STATUSES.includes(publicationStatus)) {
    errors.push(`Publication status must be one of: ${YOGA_PUBLICATION_STATUSES.join(', ')}.`);
  }

  const mediaCheck = sanitizeYogaMedia(raw?.media, true);
  if (!mediaCheck.isValid) {
    errors.push(...mediaCheck.errors);
  }

  if (errors.length > 0) {
    return { isValid: false, errors };
  }

  return {
    isValid: true,
    errors: [],
    sanitized: {
      englishName,
      sanskritName,
      slug: toYogaSlug(englishName),
      shortDescription,
      detailedInstructions,
      difficulty,
      category,
      durationSeconds,
      breathingInstructions,
      safetyNotes,
      media: mediaCheck.media,
      publicationStatus,
    },
  };
}

export function validateUpdateYogaPoseInput(
  rawInput: unknown,
  existing: SanitizedYogaPosePayload & { id?: string }
): ValidationResult<SanitizedYogaPosePayload> {
  if (!rawInput || typeof rawInput !== 'object') {
    return { isValid: false, errors: ['Update payload must be an object.'] };
  }
  const raw = asRecord(rawInput);

  const merged = {
    englishName: raw.englishName !== undefined ? raw.englishName : existing.englishName,
    sanskritName: raw.sanskritName !== undefined ? raw.sanskritName : existing.sanskritName,
    shortDescription:
      raw.shortDescription !== undefined ? raw.shortDescription : existing.shortDescription,
    detailedInstructions:
      raw.detailedInstructions !== undefined
        ? raw.detailedInstructions
        : existing.detailedInstructions,
    difficulty: raw.difficulty !== undefined ? raw.difficulty : existing.difficulty,
    category: raw.category !== undefined ? raw.category : existing.category,
    durationSeconds:
      raw.durationSeconds !== undefined ? raw.durationSeconds : existing.durationSeconds,
    breathingInstructions:
      raw.breathingInstructions !== undefined
        ? raw.breathingInstructions
        : existing.breathingInstructions,
    safetyNotes: raw.safetyNotes !== undefined ? raw.safetyNotes : existing.safetyNotes,
    media: raw.media !== undefined ? raw.media : existing.media,
    publicationStatus:
      raw.publicationStatus !== undefined ? raw.publicationStatus : existing.publicationStatus,
  };

  return validateCreateYogaPoseInput(merged);
}

export interface SanitizedYogaSetPayload {
  name: string;
  description: string;
  purpose: string;
  difficulty: YogaDifficulty;
  coverMedia: YogaMedia;
  preparationCountdownSeconds: number;
  defaultRestSeconds: number;
  preparationInstructions: string;
  closingInstructions: string;
  poses: YogaSetPoseItem[];
  poseCount: number;
  totalDurationSeconds: number;
  publicationStatus: YogaPublicationStatus;
}

export function validateYogaSetInput(
  rawInput: unknown,
  existing?: Partial<SanitizedYogaSetPayload>
): ValidationResult<SanitizedYogaSetPayload> {
  const errors: string[] = [];
  const raw = asRecord(rawInput);

  const merged: Record<string, unknown> = existing
    ? {
        name: raw.name !== undefined ? raw.name : existing.name,
        description: raw.description !== undefined ? raw.description : existing.description,
        purpose: raw.purpose !== undefined ? raw.purpose : existing.purpose,
        difficulty: raw.difficulty !== undefined ? raw.difficulty : existing.difficulty,
        coverMedia: raw.coverMedia !== undefined ? raw.coverMedia : existing.coverMedia,
        preparationCountdownSeconds:
          raw.preparationCountdownSeconds !== undefined
            ? raw.preparationCountdownSeconds
            : existing.preparationCountdownSeconds,
        defaultRestSeconds:
          raw.defaultRestSeconds !== undefined
            ? raw.defaultRestSeconds
            : existing.defaultRestSeconds,
        preparationInstructions:
          raw.preparationInstructions !== undefined
            ? raw.preparationInstructions
            : existing.preparationInstructions,
        closingInstructions:
          raw.closingInstructions !== undefined
            ? raw.closingInstructions
            : existing.closingInstructions,
        poses: raw.poses !== undefined ? raw.poses : existing.poses,
        publicationStatus:
          raw.publicationStatus !== undefined
            ? raw.publicationStatus
            : existing.publicationStatus,
      }
    : raw;

  const name = typeof merged.name === 'string' ? merged.name.trim() : '';
  if (name.length < 2 || name.length > 140) {
    errors.push('Set name must be between 2 and 140 characters.');
  }

  const description = typeof merged.description === 'string' ? merged.description.trim() : '';
  if (description.length < 5) {
    errors.push('Description must be at least 5 characters.');
  }

  const purpose = typeof merged.purpose === 'string' ? merged.purpose.trim() : '';
  if (purpose.length < 3 || purpose.length > 200) {
    errors.push('Purpose must be between 3 and 200 characters.');
  }

  const difficulty = merged.difficulty as YogaDifficulty;
  if (!YOGA_DIFFICULTIES.includes(difficulty)) {
    errors.push(`Difficulty must be one of: ${YOGA_DIFFICULTIES.join(', ')}.`);
  }

  const preparationCountdownSeconds = Math.round(
    Number(merged.preparationCountdownSeconds ?? 10)
  );
  if (
    !Number.isFinite(preparationCountdownSeconds) ||
    preparationCountdownSeconds < 0 ||
    preparationCountdownSeconds > 120
  ) {
    errors.push('Preparation countdown must be between 0 and 120 seconds.');
  }

  const defaultRestSeconds = Math.round(Number(merged.defaultRestSeconds ?? 10));
  if (
    !Number.isFinite(defaultRestSeconds) ||
    defaultRestSeconds < 0 ||
    defaultRestSeconds > 180
  ) {
    errors.push('Default rest interval must be between 0 and 180 seconds.');
  }

  const preparationInstructions =
    typeof merged.preparationInstructions === 'string'
      ? merged.preparationInstructions.trim()
      : '';
  const closingInstructions =
    typeof merged.closingInstructions === 'string'
      ? merged.closingInstructions.trim()
      : '';

  const publicationStatus: YogaPublicationStatus =
    (typeof merged.publicationStatus === 'string'
      ? merged.publicationStatus
      : 'draft') as YogaPublicationStatus;
  if (!YOGA_PUBLICATION_STATUSES.includes(publicationStatus)) {
    errors.push(`Publication status must be one of: ${YOGA_PUBLICATION_STATUSES.join(', ')}.`);
  }

  const coverCheck = sanitizeYogaMedia(merged.coverMedia || {}, false);
  if (!coverCheck.isValid) {
    errors.push(...coverCheck.errors);
  }

  const rawPoses = Array.isArray(merged.poses) ? merged.poses : [];
  if (rawPoses.length === 0) {
    errors.push('Practice set must contain at least one pose in its sequence.');
  }

  const sanitizedPoses: YogaSetPoseItem[] = [];
  rawPoses.forEach((rawItem: unknown, idx: number) => {
    const item = asRecord(rawItem);
    const poseId = typeof item.poseId === 'string' ? item.poseId.trim() : '';
    const durationSeconds = Math.round(Number(item.durationSeconds));
    const restSecondsAfter =
      item.restSecondsAfter !== undefined
        ? Math.round(Number(item.restSecondsAfter))
        : idx < rawPoses.length - 1
          ? defaultRestSeconds
          : 0;

    if (!poseId) {
      errors.push(`Pose at step ${idx + 1} is missing a poseId reference.`);
    }
    if (!Number.isFinite(durationSeconds) || durationSeconds < 5 || durationSeconds > 3600) {
      errors.push(`Pose duration at step ${idx + 1} must be between 5 and 3600 seconds.`);
    }
    if (!Number.isFinite(restSecondsAfter) || restSecondsAfter < 0 || restSecondsAfter > 180) {
      errors.push(`Rest interval after step ${idx + 1} must be between 0 and 180 seconds.`);
    }

    sanitizedPoses.push({
      poseId,
      order: idx,
      durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : 30,
      restSecondsAfter:
        idx < rawPoses.length - 1 && Number.isFinite(restSecondsAfter) ? restSecondsAfter : 0,
    });
  });

  if (errors.length > 0) {
    return { isValid: false, errors };
  }

  const totalDurationSeconds = calculateYogaSetTotalDuration(
    sanitizedPoses,
    preparationCountdownSeconds
  );

  return {
    isValid: true,
    errors: [],
    sanitized: {
      name,
      description,
      purpose,
      difficulty,
      coverMedia: coverCheck.media,
      preparationCountdownSeconds,
      defaultRestSeconds,
      preparationInstructions,
      closingInstructions,
      poses: sanitizedPoses,
      poseCount: sanitizedPoses.length,
      totalDurationSeconds,
      publicationStatus,
    },
  };
}
