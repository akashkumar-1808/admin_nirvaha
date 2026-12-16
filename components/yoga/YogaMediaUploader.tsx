'use client';

import React, { useRef, useState } from 'react';
import {
  ref,
  uploadBytesResumable,
  getDownloadURL,
  type UploadTask,
} from 'firebase/storage';
import { storage, isStorageConfigured } from '@/services/firebase/client';
import { adminPost } from '@/lib/adminApiClient';
import { validateYogaMediaFile } from '@/lib/validations/yoga';
import { YOGA_MEDIA_CONSTRAINTS, type YogaMedia } from '@/types/yoga';
import { Button } from '@/components/ui/button';
import {
  Upload,
  RefreshCw,
  Trash2,
  AlertTriangle,
  Film,
  Image as ImageIcon,
  CheckCircle2,
  X,
} from 'lucide-react';

interface YogaMediaUploaderProps {
  folder: 'poses' | 'sets';
  value: YogaMedia | null;
  onChange: (media: YogaMedia | null) => void;
  label?: string;
  helperText?: string;
  required?: boolean;
  onTemporaryUpload?: (storagePath: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function YogaMediaUploader({
  folder,
  value,
  onChange,
  label = 'Demonstration Media (Image or GIF)',
  helperText = 'Accepted: WebP, JPEG, PNG (max 5 MB) or animated GIF (max 10 MB). Stored remotely in Firebase Storage.',
  required = false,
  onTemporaryUpload,
}: YogaMediaUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeTaskRef = useRef<UploadTask | null>(null);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [sessionUploadedPaths, setSessionUploadedPaths] = useState<string[]>([]);

  const cleanupTempPathIfUnsaved = async (storagePath?: string) => {
    if (!storagePath || !sessionUploadedPaths.includes(storagePath)) {
      return;
    }
    try {
      await adminPost('/api/yoga/media/cleanup', { storagePath });
      setSessionUploadedPaths((prev) => prev.filter((p) => p !== storagePath));
    } catch {
      // Non-blocking cleanup for transient draft uploads
    }
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setPreviewFailed(false);

    const validation = validateYogaMediaFile({
      name: file.name,
      type: file.type,
      size: file.size,
    });

    if (!validation.isValid || !validation.sanitized) {
      setErrorMessage(validation.errors[0] || 'Invalid media file.');
      return;
    }

    if (!isStorageConfigured() || !storage) {
      setErrorMessage(
        'Firebase Storage bucket is not configured (NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET).'
      );
      return;
    }

    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase();
    const uniqueKey = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const storagePath = `yoga/${folder}/${uniqueKey}-${safeFileName}`;
    const storageRef = ref(storage, storagePath);

    setUploading(true);
    setProgress(0);

    try {
      const task = uploadBytesResumable(storageRef, file, {
        contentType: validation.sanitized.mimeType,
        cacheControl: 'public,max-age=31536000',
      });
      activeTaskRef.current = task;

      await new Promise<void>((resolve, reject) => {
        task.on(
          'state_changed',
          (snapshot) => {
            if (snapshot.totalBytes > 0) {
              const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
              setProgress(pct);
            }
          },
          (err) => {
            reject(err);
          },
          () => resolve()
        );
      });

      const downloadUrl = await getDownloadURL(task.snapshot.ref);

      // Clean up any prior uncommitted upload from this editing session
      const priorPath = value?.storagePath;
      if (priorPath && priorPath !== storagePath) {
        await cleanupTempPathIfUnsaved(priorPath);
      }

      setSessionUploadedPaths((prev) => [...prev, storagePath]);
      onTemporaryUpload?.(storagePath);

      onChange({
        imageUrl: downloadUrl,
        storagePath,
        mediaType: validation.sanitized.mediaType,
        mimeType: validation.sanitized.mimeType,
        fileName: safeFileName,
        fileSizeBytes: file.size,
      });
    } catch (err: unknown) {
      const storageErr =
        err && typeof err === 'object' ? (err as { code?: string; message?: string }) : {};
      if (storageErr.code === 'storage/canceled') {
        setErrorMessage('Upload canceled.');
      } else if (storageErr.code === 'storage/unauthorized') {
        setErrorMessage(
          'Upload blocked by Firebase Storage rules. Verify admin permissions and Storage rule deployment.'
        );
      } else {
        setErrorMessage(storageErr.message || 'Upload failed. Please try again.');
      }
    } finally {
      activeTaskRef.current = null;
      setUploading(false);
    }
  };

  const handleCancelUpload = () => {
    if (activeTaskRef.current) {
      activeTaskRef.current.cancel();
      activeTaskRef.current = null;
    }
    setUploading(false);
    setProgress(0);
  };

  const handleRemove = async () => {
    const oldPath = value?.storagePath;
    onChange(null);
    setErrorMessage(null);
    setPreviewFailed(false);
    await cleanupTempPathIfUnsaved(oldPath);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label} {required && <span className="text-red-400">*</span>}
        </label>
        <span className="text-[11px] text-muted-foreground">
          Max {YOGA_MEDIA_CONSTRAINTS.MAX_IMAGE_BYTES / (1024 * 1024)}MB img ·{' '}
          {YOGA_MEDIA_CONSTRAINTS.MAX_GIF_BYTES / (1024 * 1024)}MB GIF
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={handleFileSelected}
      />

      {!value?.imageUrl ? (
        <div
          onClick={() => !uploading && inputRef.current?.click()}
          className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/50 bg-secondary/10 px-6 py-8 text-center cursor-pointer hover:border-primary/60 hover:bg-primary/5 transition-all"
        >
          <div className="h-12 w-12 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary mb-3">
            <Upload className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-foreground">
            {uploading ? 'Uploading to Firebase Storage...' : 'Click to upload image or GIF'}
          </p>
          <p className="text-xs text-muted-foreground mt-1 max-w-md">{helperText}</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border/30 bg-card/60 overflow-hidden">
          <div className="relative bg-black/50 flex items-center justify-center max-h-64 min-h-40 overflow-hidden">
            {!previewFailed ? (
              <img
                src={value.imageUrl}
                alt={value.fileName || 'Yoga demonstration preview'}
                className="max-h-64 w-auto object-contain"
                onError={() => setPreviewFailed(true)}
              />
            ) : (
              <div className="p-6 text-xs text-muted-foreground text-center">
                Preview unavailable, but media URL is saved.
              </div>
            )}
            <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/75 border border-white/15 px-2.5 py-1 text-[11px] font-medium text-white">
              {value.mediaType === 'gif' ? (
                <Film className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5 text-emerald-400" />
              )}
              <span>{value.mediaType === 'gif' ? 'Animated GIF' : 'Image'}</span>
              {value.fileSizeBytes > 0 && (
                <span className="text-white/70">· {formatBytes(value.fileSizeBytes)}</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-t border-border/20 bg-secondary/10">
            <div className="flex items-center gap-2 text-xs text-emerald-400 min-w-0">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="truncate font-mono">
                {value.fileName || value.storagePath || 'Remote media connected'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                Replace Media
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={uploading}
                onClick={handleRemove}
                className="text-red-400 hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5 mr-1" />
                Remove
              </Button>
            </div>
          </div>
        </div>
      )}

      {uploading && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-primary">Uploading media to Firebase Storage...</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-foreground">{progress}%</span>
              <button
                type="button"
                onClick={handleCancelUpload}
                className="text-muted-foreground hover:text-foreground"
                title="Cancel upload"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
            <div
              className="h-full bg-primary transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-300">
          <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
}
