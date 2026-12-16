'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useToast } from '@/components/ui/toast';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { YogaMediaUploader } from '@/components/yoga/YogaMediaUploader';
import { adminPost, adminPut } from '@/lib/adminApiClient';
import { validateCreateYogaPoseInput } from '@/lib/validations/yoga';
import {
  YOGA_CATEGORY_LABELS,
  YOGA_DIFFICULTIES,
  YOGA_DIFFICULTY_LABELS,
  YOGA_POSE_CATEGORIES,
  type YogaDifficulty,
  type YogaMedia,
  type YogaPose,
  type YogaPoseCategory,
  type YogaPublicationStatus,
} from '@/types/yoga';
import {
  ArrowLeft,
  Save,
  Send,
  Loader2,
  ShieldAlert,
  Wind,
  Sparkles,
  Image as ImageIcon,
} from 'lucide-react';

interface PoseFormProps {
  mode: 'create' | 'edit';
  initialPose?: YogaPose;
}

const DIFFICULTY_OPTIONS = YOGA_DIFFICULTIES.map((d) => ({
  value: d,
  label: YOGA_DIFFICULTY_LABELS[d],
}));

const CATEGORY_OPTIONS = YOGA_POSE_CATEGORIES.map((c) => ({
  value: c,
  label: YOGA_CATEGORY_LABELS[c],
}));

export function PoseForm({ mode, initialPose }: PoseFormProps) {
  const router = useRouter();
  const { toast } = useToast();

  const [englishName, setEnglishName] = useState(initialPose?.englishName || '');
  const [sanskritName, setSanskritName] = useState(initialPose?.sanskritName || '');
  const [shortDescription, setShortDescription] = useState(initialPose?.shortDescription || '');
  const [detailedInstructions, setDetailedInstructions] = useState(
    initialPose?.detailedInstructions || ''
  );
  const [difficulty, setDifficulty] = useState<YogaDifficulty>(
    initialPose?.difficulty || 'beginner'
  );
  const [category, setCategory] = useState<YogaPoseCategory>(
    initialPose?.category || 'restorative'
  );
  const [durationSeconds, setDurationSeconds] = useState(
    String(initialPose?.durationSeconds || 45)
  );
  const [breathingInstructions, setBreathingInstructions] = useState(
    initialPose?.breathingInstructions || ''
  );
  const [safetyNotes, setSafetyNotes] = useState(initialPose?.safetyNotes || '');
  const [media, setMedia] = useState<YogaMedia | null>(
    initialPose?.media?.imageUrl ? initialPose.media : null
  );
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);

  const handleSubmit = async (targetStatus: YogaPublicationStatus) => {
    setFormErrors([]);

    const payload = {
      englishName,
      sanskritName,
      shortDescription,
      detailedInstructions,
      difficulty,
      category,
      durationSeconds: Number(durationSeconds),
      breathingInstructions,
      safetyNotes,
      media: media || undefined,
      publicationStatus: targetStatus,
    };

    const validation = validateCreateYogaPoseInput(payload);
    if (!validation.isValid) {
      setFormErrors(validation.errors);
      toast(validation.errors[0] || 'Please fix validation errors', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const response =
        mode === 'create'
          ? await adminPost<YogaPose>('/api/yoga/poses', payload)
          : await adminPut<YogaPose & { affectedPublishedSets?: Array<{ id: string; name: string }> }>(
              `/api/yoga/poses/${initialPose!.id}`,
              payload
            );

      if (!response.success) {
        toast(response.error || 'Failed to save yoga pose', 'error');
        return;
      }

      const affected = (
        response.data as { affectedPublishedSets?: Array<{ id: string; name: string }> } | undefined
      )?.affectedPublishedSets;
      if (Array.isArray(affected) && affected.length > 0) {
        toast(
          `Pose saved as ${targetStatus}. Warning: ${affected.length} published set(s) reference this pose.`,
          'info'
        );
      } else {
        toast(
          targetStatus === 'published'
            ? 'Yoga pose published successfully.'
            : 'Yoga pose saved cleanly.',
          'success'
        );
      }

      router.push('/yoga');
      router.refresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unexpected error saving pose';
      toast(message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link href="/yoga">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-1.5" />
              Yoga Studio
            </Button>
          </Link>
          <div>
            <h1 className="font-serif text-3xl font-medium text-foreground">
              {mode === 'create' ? 'Create Yoga Pose' : `Edit ${initialPose?.englishName || 'Pose'}`}
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Remote-first pose catalog managed centrally for Nirvaha mobile practice sets.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => handleSubmit('draft')}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Save className="h-4 w-4 mr-2" />
            )}
            Save as Draft
          </Button>
          <Button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit('published')}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Send className="h-4 w-4 mr-2" />
            )}
            {initialPose?.publicationStatus === 'published' ? 'Save Published' : 'Publish Pose'}
          </Button>
        </div>
      </div>

      {formErrors.length > 0 && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 space-y-1">
          {formErrors.map((err, idx) => (
            <p key={idx} className="text-sm text-red-300">
              • {err}
            </p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 text-primary" />
                <CardTitle>Pose Identity & Guidance</CardTitle>
              </div>
              <CardDescription>
                Provide bilingual naming, posture alignment cues, and hold duration.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    English Name <span className="text-red-400">*</span>
                  </label>
                  <Input
                    value={englishName}
                    onChange={(e) => setEnglishName(e.target.value)}
                    placeholder="e.g. Child's Pose"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Sanskrit Name
                  </label>
                  <Input
                    value={sanskritName}
                    onChange={(e) => setSanskritName(e.target.value)}
                    placeholder="e.g. Balasana"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Category <span className="text-red-400">*</span>
                  </label>
                  <Select
                    options={CATEGORY_OPTIONS}
                    value={category}
                    onChange={(v) => setCategory(v as YogaPoseCategory)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Difficulty <span className="text-red-400">*</span>
                  </label>
                  <Select
                    options={DIFFICULTY_OPTIONS}
                    value={difficulty}
                    onChange={(v) => setDifficulty(v as YogaDifficulty)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Default Hold (Seconds) <span className="text-red-400">*</span>
                  </label>
                  <Input
                    type="number"
                    min={5}
                    max={3600}
                    value={durationSeconds}
                    onChange={(e) => setDurationSeconds(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Short Description <span className="text-red-400">*</span>
                </label>
                <Input
                  value={shortDescription}
                  onChange={(e) => setShortDescription(e.target.value)}
                  placeholder="One-sentence overview shown on pose cards"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Detailed Step-by-Step Instructions <span className="text-red-400">*</span>
                </label>
                <Textarea
                  value={detailedInstructions}
                  onChange={(e) => setDetailedInstructions(e.target.value)}
                  placeholder="Explain posture alignment, transitions, and gentle variations clearly."
                  className="min-h-[140px]"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <Wind className="h-4 w-4 text-primary" />
                <CardTitle>Breath & Safety Cues</CardTitle>
              </div>
              <CardDescription>
                Include mindful breathing cadence and supportive modifications without medical claims.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Breathing Instructions
                </label>
                <Textarea
                  value={breathingInstructions}
                  onChange={(e) => setBreathingInstructions(e.target.value)}
                  placeholder="e.g. Inhale to lengthen the spine; exhale softly as your hips settle toward heels."
                  className="min-h-[90px]"
                />
              </div>
              <div>
                <div className="flex items-center gap-1.5 mb-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Safety Notes & Gentle Modifications
                  </label>
                </div>
                <Textarea
                  value={safetyNotes}
                  onChange={(e) => setSafetyNotes(e.target.value)}
                  placeholder="e.g. Place a folded blanket under knees if tender; keep practice pain-free."
                  className="min-h-[90px]"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <ImageIcon className="h-4 w-4 text-primary" />
                <CardTitle>Pose Visual</CardTitle>
              </div>
              <CardDescription>
                Uploaded to Firebase Storage and loaded on-demand in mobile screens.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <YogaMediaUploader
                folder="poses"
                value={media}
                onChange={setMedia}
                required
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
