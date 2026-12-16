'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useToast } from '@/components/ui/toast';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { YogaMediaUploader } from '@/components/yoga/YogaMediaUploader';
import { adminGet, adminPost, adminPut } from '@/lib/adminApiClient';
import { validateYogaSetInput } from '@/lib/validations/yoga';
import {
  YOGA_CATEGORY_LABELS,
  YOGA_DIFFICULTIES,
  YOGA_DIFFICULTY_LABELS,
  calculateYogaSetTotalDuration,
  formatYogaDuration,
  type YogaDifficulty,
  type YogaMedia,
  type YogaPose,
  type YogaPracticeSet,
  type YogaPublicationStatus,
  type YogaSetPoseItem,
} from '@/types/yoga';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  AlertTriangle,
  Clock,
  Eye,
  Loader2,
  Plus,
  Save,
  Search,
  Send,
  Trash2,
} from 'lucide-react';

interface PracticeSetFormProps {
  mode: 'create' | 'edit';
  initialSet?: YogaPracticeSet & {
    resolvedPoses?: Record<string, YogaPose>;
    unavailablePoseIds?: string[];
  };
}

const DIFFICULTY_OPTIONS = YOGA_DIFFICULTIES.map((d) => ({
  value: d,
  label: YOGA_DIFFICULTY_LABELS[d],
}));

export function PracticeSetForm({ mode, initialSet }: PracticeSetFormProps) {
  const router = useRouter();
  const { toast } = useToast();

  const [name, setName] = useState(initialSet?.name || '');
  const [purpose, setPurpose] = useState(initialSet?.purpose || '');
  const [description, setDescription] = useState(initialSet?.description || '');
  const [difficulty, setDifficulty] = useState<YogaDifficulty>(
    initialSet?.difficulty || 'beginner'
  );
  const [coverMedia, setCoverMedia] = useState<YogaMedia | null>(
    initialSet?.coverMedia?.imageUrl ? initialSet.coverMedia : null
  );
  const [preparationCountdownSeconds, setPreparationCountdownSeconds] = useState(
    String(initialSet?.preparationCountdownSeconds ?? 10)
  );
  const [defaultRestSeconds, setDefaultRestSeconds] = useState(
    String(initialSet?.defaultRestSeconds ?? 10)
  );
  const [preparationInstructions, setPreparationInstructions] = useState(
    initialSet?.preparationInstructions || ''
  );
  const [closingInstructions, setClosingInstructions] = useState(
    initialSet?.closingInstructions || ''
  );
  const [sequence, setSequence] = useState<YogaSetPoseItem[]>(
    Array.isArray(initialSet?.poses) ? initialSet.poses : []
  );

  const [publishedPoses, setPublishedPoses] = useState<YogaPose[]>([]);
  const [poseLookup, setPoseLookup] = useState<Record<string, YogaPose>>(
    initialSet?.resolvedPoses || {}
  );
  const [posesLoading, setPosesLoading] = useState(true);
  const [pickerSearch, setPickerSearch] = useState('');
  const [showSequencePreview, setShowSequencePreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const loadPoses = async () => {
      setPosesLoading(true);
      try {
        const res = await adminGet<YogaPose[]>('/api/yoga/poses?status=published&limit=100');
        if (!active) return;
        const list = Array.isArray(res.data) ? res.data : [];
        setPublishedPoses(list);
        setPoseLookup((prev) => {
          const merged = { ...prev };
          list.forEach((p) => {
            merged[p.id] = p;
          });
          return merged;
        });
      } catch {
        // Error handled cleanly with empty state
      } finally {
        if (active) setPosesLoading(false);
      }
    };
    loadPoses();
    return () => {
      active = false;
    };
  }, []);

  const filteredAvailablePoses = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return publishedPoses;
    return publishedPoses.filter(
      (p) =>
        p.englishName.toLowerCase().includes(q) ||
        p.sanskritName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [publishedPoses, pickerSearch]);

  const unavailablePoseIdsInSequence = useMemo(() => {
    return sequence
      .map((item) => item.poseId)
      .filter((poseId) => {
        const pose = poseLookup[poseId];
        return !pose || pose.publicationStatus !== 'published';
      });
  }, [sequence, poseLookup]);

  const totalDurationSeconds = useMemo(() => {
    const prep = Number(preparationCountdownSeconds) || 0;
    return calculateYogaSetTotalDuration(sequence, prep);
  }, [sequence, preparationCountdownSeconds]);

  const addPoseToSequence = (pose: YogaPose) => {
    const restVal = Math.max(0, Math.round(Number(defaultRestSeconds) || 0));
    setSequence((prev) => {
      const updated = prev.map((item, idx) =>
        idx === prev.length - 1 && item.restSecondsAfter === 0
          ? { ...item, restSecondsAfter: restVal }
          : item
      );
      return [
        ...updated,
        {
          poseId: pose.id,
          order: updated.length,
          durationSeconds: pose.durationSeconds || 45,
          restSecondsAfter: 0,
        },
      ];
    });
  };

  const movePose = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= sequence.length) return;
    setSequence((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy.map((item, idx) => ({
        ...item,
        order: idx,
        restSecondsAfter:
          idx < copy.length - 1
            ? item.restSecondsAfter > 0
              ? item.restSecondsAfter
              : Math.max(0, Math.round(Number(defaultRestSeconds) || 0))
            : 0,
      }));
    });
  };

  const removePose = (index: number) => {
    setSequence((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((item, idx, arr) => ({
          ...item,
          order: idx,
          restSecondsAfter: idx < arr.length - 1 ? item.restSecondsAfter : 0,
        }))
    );
  };

  const updatePoseTiming = (
    index: number,
    field: 'durationSeconds' | 'restSecondsAfter',
    rawVal: string
  ) => {
    const numeric = Math.max(0, Math.round(Number(rawVal) || 0));
    setSequence((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, [field]: numeric } : item
      )
    );
  };

  const handleSubmit = async (targetStatus: YogaPublicationStatus) => {
    setFormErrors([]);

    if (targetStatus === 'published' && unavailablePoseIdsInSequence.length > 0) {
      const msg =
        'Cannot publish set because it contains unpublished, archived, or deleted poses. Remove or republish them first.';
      setFormErrors([msg]);
      toast(msg, 'error');
      return;
    }

    const payload = {
      name,
      purpose,
      description,
      difficulty,
      coverMedia: coverMedia || undefined,
      preparationCountdownSeconds: Number(preparationCountdownSeconds),
      defaultRestSeconds: Number(defaultRestSeconds),
      preparationInstructions,
      closingInstructions,
      poses: sequence,
      publicationStatus: targetStatus,
    };

    const validation = validateYogaSetInput(payload);
    if (!validation.isValid) {
      setFormErrors(validation.errors);
      toast(validation.errors[0] || 'Please fix validation errors', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res =
        mode === 'create'
          ? await adminPost<YogaPracticeSet>('/api/yoga/sets', payload)
          : await adminPut<YogaPracticeSet>(`/api/yoga/sets/${initialSet!.id}`, payload);

      if (!res.success) {
        toast(res.error || 'Failed to save practice set', 'error');
        return;
      }

      toast(
        targetStatus === 'published'
          ? 'Practice set published successfully.'
          : 'Practice set saved cleanly.',
        'success'
      );
      router.push('/yoga');
      router.refresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unexpected error saving practice set';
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
              {mode === 'create'
                ? 'Build Yoga Practice Set'
                : `Edit ${initialSet?.name || 'Practice Set'}`}
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Compose sequences from published poses by reference without duplicating documents.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setShowSequencePreview((s) => !s)}
          >
            <Eye className="h-4 w-4 mr-2" />
            {showSequencePreview ? 'Hide Preview' : 'Preview Sequence'}
          </Button>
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
            Save Draft
          </Button>
          <Button
            type="button"
            disabled={submitting || unavailablePoseIdsInSequence.length > 0}
            onClick={() => handleSubmit('published')}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Send className="h-4 w-4 mr-2" />
            )}
            Publish Set
          </Button>
        </div>
      </div>

      {unavailablePoseIdsInSequence.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-sm text-amber-200">
          <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Unavailable Pose Reference Detected</p>
            <p className="text-xs text-amber-200/80 mt-0.5">
              {unavailablePoseIdsInSequence.length} pose(s) in this sequence are unpublished,
              archived, or deleted. Remove unavailable poses or republish them before publishing
              this set.
            </p>
          </div>
        </div>
      )}

      {formErrors.length > 0 && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 space-y-1">
          {formErrors.map((err, idx) => (
            <p key={idx} className="text-sm text-red-300">
              • {err}
            </p>
          ))}
        </div>
      )}

      {showSequencePreview && (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader>
            <CardTitle>Guided Session Timeline Preview</CardTitle>
            <CardDescription>
              Total Calculated Duration: {formatYogaDuration(totalDurationSeconds)} ({sequence.length}{' '}
              {sequence.length === 1 ? 'pose' : 'poses'})
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {Number(preparationCountdownSeconds) > 0 && (
              <div className="flex items-center justify-between rounded-xl border border-border/30 bg-card/70 px-4 py-2.5">
                <span className="text-foreground/90 font-medium">
                  Preparation Settling In
                </span>
                <span className="font-mono text-xs text-primary">
                  {preparationCountdownSeconds}s
                </span>
              </div>
            )}
            {sequence.map((item, idx) => {
              const pose = poseLookup[item.poseId];
              const isUnavailable = !pose || pose.publicationStatus !== 'published';
              return (
                <React.Fragment key={`${item.poseId}-${idx}`}>
                  <div className="flex items-center justify-between rounded-xl border border-border/30 bg-card/90 px-4 py-2.5">
                    <div>
                      <span className="text-xs text-muted-foreground mr-2">
                        #{idx + 1}
                      </span>
                      <span className="font-medium text-foreground">
                        {pose?.englishName || `Missing Pose (${item.poseId})`}
                      </span>
                      {isUnavailable && (
                        <span className="ml-2 text-xs text-amber-400">(Unavailable)</span>
                      )}
                    </div>
                    <span className="font-mono text-xs text-emerald-400">
                      {item.durationSeconds}s
                    </span>
                  </div>
                  {idx < sequence.length - 1 && item.restSecondsAfter > 0 && (
                    <div className="flex items-center justify-between rounded-xl border border-dashed border-border/30 px-4 py-1.5 text-xs text-muted-foreground">
                      <span>Transition / Rest Interval</span>
                      <span className="font-mono">{item.restSecondsAfter}s</span>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
            {closingInstructions.trim() && (
              <div className="rounded-xl border border-border/30 bg-card/70 px-4 py-2.5 text-xs text-muted-foreground">
                Closing note: {closingInstructions}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Set Overview & Timing Defaults</CardTitle>
              <CardDescription>
                Configure purpose, difficulty, preparation timer, and closing guidance.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Set Name <span className="text-red-400">*</span>
                  </label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Gentle Evening Unwind"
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
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Purpose <span className="text-red-400">*</span>
                </label>
                <Input
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="e.g. Release neck stiffness and prepare body for restful stillness"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Description <span className="text-red-400">*</span>
                </label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Who this sequence is suited for and what to expect."
                  className="min-h-[90px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Preparation Countdown (sec)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={120}
                    value={preparationCountdownSeconds}
                    onChange={(e) => setPreparationCountdownSeconds(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Default Rest Interval (sec)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={180}
                    value={defaultRestSeconds}
                    onChange={(e) => setDefaultRestSeconds(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Preparation Instructions
                  </label>
                  <Textarea
                    value={preparationInstructions}
                    onChange={(e) => setPreparationInstructions(e.target.value)}
                    placeholder="Optional settling cue before first pose"
                    className="min-h-[80px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Closing Instructions
                  </label>
                  <Textarea
                    value={closingInstructions}
                    onChange={(e) => setClosingInstructions(e.target.value)}
                    placeholder="Optional reflection cue shown on completion"
                    className="min-h-[80px]"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Ordered Pose Sequence ({sequence.length})</CardTitle>
                  <CardDescription>
                    Reorder poses and tailor individual hold durations or transition rests.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary">
                  <Clock className="h-4 w-4" />
                  <span>Total: {formatYogaDuration(totalDurationSeconds)}</span>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {sequence.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border/40 p-8 text-center text-sm text-muted-foreground">
                  No poses added yet. Choose published poses from the Pose Picker on the right.
                </div>
              ) : (
                sequence.map((item, idx) => {
                  const pose = poseLookup[item.poseId];
                  const isUnavailable = !pose || pose.publicationStatus !== 'published';
                  const isLast = idx === sequence.length - 1;

                  return (
                    <div
                      key={`${item.poseId}-${idx}`}
                      className="rounded-xl border border-border/30 bg-secondary/15 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="h-7 w-7 rounded-lg bg-primary/20 text-primary text-xs font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          {pose?.media?.imageUrl && (
                            <img
                              src={pose.media.imageUrl}
                              alt={pose.englishName}
                              className="h-11 w-11 rounded-lg object-cover border border-border/30 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate">
                              {pose?.englishName || `Unknown Pose (${item.poseId})`}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">
                              {pose
                                ? `${pose.sanskritName || YOGA_CATEGORY_LABELS[pose.category]} · ${YOGA_DIFFICULTY_LABELS[pose.difficulty]}`
                                : 'Missing pose document'}
                            </p>
                            {isUnavailable && (
                              <p className="text-xs text-amber-400 font-medium mt-0.5">
                                Unavailable ({pose?.publicationStatus || 'deleted'}) — blocks publishing
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={idx === 0}
                            onClick={() => movePose(idx, -1)}
                            title="Move up"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isLast}
                            onClick={() => movePose(idx, 1)}
                            title="Move down"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removePose(idx)}
                            className="text-red-400 hover:text-red-300"
                            title="Remove pose"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                            Pose Hold Duration (sec)
                          </label>
                          <Input
                            type="number"
                            min={5}
                            max={3600}
                            value={item.durationSeconds}
                            onChange={(e) =>
                              updatePoseTiming(idx, 'durationSeconds', e.target.value)
                            }
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                            {isLast ? 'Final Pose (No Transition Rest)' : 'Rest After Pose (sec)'}
                          </label>
                          <Input
                            type="number"
                            min={0}
                            max={180}
                            disabled={isLast}
                            value={isLast ? 0 : item.restSecondsAfter}
                            onChange={(e) =>
                              updatePoseTiming(idx, 'restSecondsAfter', e.target.value)
                            }
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Cover Image</CardTitle>
              <CardDescription>
                Cover image or GIF representing this yoga practice set.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <YogaMediaUploader
                folder="sets"
                value={coverMedia}
                onChange={setCoverMedia}
                label="Set Cover Media"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Published Pose Picker</CardTitle>
              <CardDescription>
                Only published poses can be added to new sequences.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-3.5" />
                <Input
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Search published poses..."
                  className="pl-10"
                />
              </div>

              {posesLoading ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                </div>
              ) : filteredAvailablePoses.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border/30 p-4 text-center text-xs text-muted-foreground">
                  No published poses match your filter. Publish poses first in Pose Library.
                </div>
              ) : (
                <div className="max-h-[420px] overflow-y-auto space-y-2 pr-1">
                  {filteredAvailablePoses.map((pose) => (
                    <div
                      key={pose.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/25 bg-secondary/10 p-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {pose.media?.imageUrl && (
                          <img
                            src={pose.media.imageUrl}
                            alt={pose.englishName}
                            className="h-10 w-10 rounded-lg object-cover shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">
                            {pose.englishName}
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {pose.durationSeconds}s · {YOGA_DIFFICULTY_LABELS[pose.difficulty]}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => addPoseToSequence(pose)}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Add
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
