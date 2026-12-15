'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useToast } from '@/components/ui/toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Dialog } from '@/components/ui/dialog';
import { adminDelete, adminGet, adminPost } from '@/lib/adminApiClient';
import {
  YOGA_CATEGORY_LABELS,
  YOGA_DIFFICULTIES,
  YOGA_DIFFICULTY_LABELS,
  YOGA_POSE_CATEGORIES,
  formatYogaDuration,
  type YogaPose,
  type YogaSetWithAvailability,
} from '@/types/yoga';
import {
  Activity,
  AlertTriangle,
  Archive,
  Clock,
  Edit3,
  Film,
  Flower2,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { cn } from '@/utils/cn';

const STATUS_BADGE_STYLES: Record<string, string> = {
  published: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  draft: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30',
  archived: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
};

const CATEGORY_FILTER_OPTIONS = [
  { value: 'all', label: 'All Categories' },
  ...YOGA_POSE_CATEGORIES.map((c) => ({
    value: c,
    label: YOGA_CATEGORY_LABELS[c],
  })),
];

const DIFFICULTY_FILTER_OPTIONS = [
  { value: 'all', label: 'All Difficulties' },
  ...YOGA_DIFFICULTIES.map((d) => ({
    value: d,
    label: YOGA_DIFFICULTY_LABELS[d],
  })),
];

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'All Statuses' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Draft' },
  { value: 'archived', label: 'Archived' },
];

export default function YogaStudioPage() {
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<'poses' | 'sets'>('poses');
  const [poses, setPoses] = useState<YogaPose[]>([]);
  const [sets, setSets] = useState<YogaSetWithAvailability[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [difficultyFilter, setDifficultyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'pose' | 'set';
    id: string;
    name: string;
    mode: 'archive' | 'delete';
  } | null>(null);

  const fetchYogaStudioData = useCallback(async () => {
    const poseParams = new URLSearchParams({ limit: '50' });
    if (statusFilter !== 'all') poseParams.set('status', statusFilter);
    if (categoryFilter !== 'all') poseParams.set('category', categoryFilter);
    if (difficultyFilter !== 'all') poseParams.set('difficulty', difficultyFilter);
    if (search.trim()) poseParams.set('search', search.trim());

    const setParams = new URLSearchParams({ limit: '50' });
    if (statusFilter !== 'all') setParams.set('status', statusFilter);
    if (difficultyFilter !== 'all') setParams.set('difficulty', difficultyFilter);
    if (search.trim()) setParams.set('search', search.trim());

    const [posesRes, setsRes] = await Promise.all([
      adminGet<YogaPose[]>(`/api/yoga/poses?${poseParams.toString()}`),
      adminGet<YogaSetWithAvailability[]>(`/api/yoga/sets?${setParams.toString()}`),
    ]);

    return {
      poses: Array.isArray(posesRes.data) ? posesRes.data : [],
      sets: Array.isArray(setsRes.data) ? setsRes.data : [],
    };
  }, [search, categoryFilter, difficultyFilter, statusFilter]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchYogaStudioData();
      setPoses(data.poses);
      setSets(data.sets);
    } catch {
      toast('Unable to load Yoga Studio data', 'error');
    } finally {
      setLoading(false);
    }
  }, [fetchYogaStudioData, toast]);

  useEffect(() => {
    let active = true;
    fetchYogaStudioData()
      .then((data) => {
        if (!active) return;
        setPoses(data.poses);
        setSets(data.sets);
      })
      .catch(() => {
        if (active) toast('Unable to load Yoga Studio data', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchYogaStudioData, toast]);

  const handlePublishToggle = async (
    type: 'pose' | 'set',
    id: string,
    currentStatus: string
  ) => {
    const action = currentStatus === 'published' ? 'unpublish' : 'publish';
    setActionLoadingId(id);
    try {
      const endpoint =
        type === 'pose'
          ? `/api/yoga/poses/${id}/publish`
          : `/api/yoga/sets/${id}/publish`;
      const res = await adminPost<{ affectedPublishedSets?: Array<{ id: string; name: string }> }>(
        endpoint,
        { action }
      );
      if (!res.success) {
        toast(res.error || 'Status update failed', 'error');
        return;
      }

      const affected = res.data?.affectedPublishedSets;
      if (Array.isArray(affected) && affected.length > 0) {
        toast(
          `Pose unpublished. Warning: ${affected.length} published practice set(s) still reference it.`,
          'info'
        );
      } else {
        toast(
          action === 'publish' ? 'Published to mobile catalogue.' : 'Moved back to draft.',
          'success'
        );
      }
      await loadData();
    } finally {
      setActionLoadingId(null);
    }
  };

  const confirmArchiveOrDelete = async () => {
    if (!deleteTarget) return;
    setActionLoadingId(deleteTarget.id);
    try {
      const base =
        deleteTarget.type === 'pose'
          ? `/api/yoga/poses/${deleteTarget.id}`
          : `/api/yoga/sets/${deleteTarget.id}`;
      const endpoint =
        deleteTarget.mode === 'archive' ? `${base}?mode=archive` : base;
      const res = await adminDelete<Record<string, unknown>>(endpoint);
      if (!res.success) {
        toast(res.error || 'Action failed', 'error');
        return;
      }

      toast(
        deleteTarget.mode === 'archive'
          ? `${deleteTarget.name} archived.`
          : `${deleteTarget.name} deleted and Storage asset cleaned.`,
        'success'
      );
      setDeleteTarget(null);
      await loadData();
    } finally {
      setActionLoadingId(null);
    }
  };

  const publishedPoseCount = poses.filter((p) => p.publicationStatus === 'published').length;
  const publishedSetCount = sets.filter((s) => s.publicationStatus === 'published').length;

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-medium text-foreground">
            Yoga Practice Studio
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Centrally manage remote poses, GIF/WebP demonstrations, and guided practice sets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="ghost" size="sm" onClick={loadData}>
            <RefreshCw className="h-4 w-4 mr-1.5" />
            Refresh
          </Button>
          <Link href="/yoga/poses/new">
            <Button variant="outline">
              <Plus className="h-4 w-4 mr-1.5" />
              New Pose
            </Button>
          </Link>
          <Link href="/yoga/sets/new">
            <Button>
              <Plus className="h-4 w-4 mr-1.5" />
              New Practice Set
            </Button>
          </Link>
        </div>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Total Poses</p>
              <p className="text-2xl font-serif font-semibold mt-1">{poses.length}</p>
            </div>
            <Flower2 className="h-5 w-5 text-primary" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Live Poses</p>
              <p className="text-2xl font-serif font-semibold mt-1 text-emerald-400">
                {publishedPoseCount}
              </p>
            </div>
            <Activity className="h-5 w-5 text-emerald-400" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                Practice Sets
              </p>
              <p className="text-2xl font-serif font-semibold mt-1">{sets.length}</p>
            </div>
            <Layers className="h-5 w-5 text-primary" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Live Sets</p>
              <p className="text-2xl font-serif font-semibold mt-1 text-emerald-400">
                {publishedSetCount}
              </p>
            </div>
            <Clock className="h-5 w-5 text-emerald-400" />
          </CardContent>
        </Card>
      </div>

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/30 pb-3">
        <div className="flex items-center gap-2">
          <Button
            variant={activeTab === 'poses' ? 'primary' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('poses')}
          >
            Poses Library ({poses.length})
          </Button>
          <Button
            variant={activeTab === 'sets' ? 'primary' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('sets')}
          >
            Practice Sets ({sets.length})
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex items-center gap-2.5 w-full lg:w-auto">
          <div className="relative min-w-[210px]">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-3.5" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or description..."
              className="pl-10"
            />
          </div>
          {activeTab === 'poses' && (
            <Select
              options={CATEGORY_FILTER_OPTIONS}
              value={categoryFilter}
              onChange={setCategoryFilter}
              className="lg:w-44"
            />
          )}
          <Select
            options={DIFFICULTY_FILTER_OPTIONS}
            value={difficultyFilter}
            onChange={setDifficultyFilter}
            className="lg:w-40"
          />
          <Select
            options={STATUS_FILTER_OPTIONS}
            value={statusFilter}
            onChange={setStatusFilter}
            className="lg:w-36"
          />
        </div>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
        </div>
      ) : activeTab === 'poses' ? (
        poses.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center space-y-3">
              <p className="text-sm text-muted-foreground">
                No yoga poses found matching your filters.
              </p>
              <Link href="/yoga/poses/new">
                <Button>Create First Yoga Pose</Button>
              </Link>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {poses.map((pose) => (
              <Card key={pose.id} className="overflow-hidden">
                <CardContent className="p-4 flex gap-4">
                  <div className="relative h-24 w-24 rounded-xl overflow-hidden border border-border/30 bg-black/40 shrink-0">
                    {pose.media?.imageUrl ? (
                      <img
                        src={pose.media.imageUrl}
                        alt={pose.englishName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full flex items-center justify-center text-muted-foreground text-xs">
                        No media
                      </div>
                    )}
                    {pose.media?.mediaType === 'gif' && (
                      <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 flex items-center gap-0.5">
                        <Film className="h-2.5 w-2.5" />
                        GIF
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-serif text-lg font-medium text-foreground truncate">
                            {pose.englishName}
                          </h3>
                          {pose.sanskritName && (
                            <p className="text-xs italic text-muted-foreground truncate">
                              {pose.sanskritName}
                            </p>
                          )}
                        </div>
                        <span
                          className={cn(
                            'rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize shrink-0',
                            STATUS_BADGE_STYLES[pose.publicationStatus]
                          )}
                        >
                          {pose.publicationStatus}
                        </span>
                      </div>

                      <p className="text-xs text-muted-foreground mt-1.5 line-clamp-2">
                        {pose.shortDescription}
                      </p>

                      <p className="text-[11px] text-primary mt-1.5">
                        {YOGA_CATEGORY_LABELS[pose.category]} ·{' '}
                        {YOGA_DIFFICULTY_LABELS[pose.difficulty]} · {pose.durationSeconds}s
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-2 border-t border-border/20">
                      <Link href={`/yoga/poses/${pose.id}/edit`}>
                        <Button size="sm" variant="outline">
                          <Edit3 className="h-3.5 w-3.5 mr-1" />
                          Edit
                        </Button>
                      </Link>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={actionLoadingId === pose.id}
                        onClick={() =>
                          handlePublishToggle('pose', pose.id, pose.publicationStatus)
                        }
                      >
                        <Send className="h-3.5 w-3.5 mr-1" />
                        {pose.publicationStatus === 'published' ? 'Unpublish' : 'Publish'}
                      </Button>
                      {pose.publicationStatus !== 'archived' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setDeleteTarget({
                              type: 'pose',
                              id: pose.id,
                              name: pose.englishName,
                              mode: 'archive',
                            })
                          }
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-400 hover:text-red-300"
                        onClick={() =>
                          setDeleteTarget({
                            type: 'pose',
                            id: pose.id,
                            name: pose.englishName,
                            mode: 'delete',
                          })
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : sets.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center space-y-3">
            <p className="text-sm text-muted-foreground">
              No practice sets found matching your filters.
            </p>
            <Link href="/yoga/sets/new">
              <Button>Build First Practice Set</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sets.map((set) => (
            <Card key={set.id} className="overflow-hidden">
              <CardContent className="p-4 flex gap-4">
                <div className="h-24 w-24 rounded-xl overflow-hidden border border-border/30 bg-black/40 shrink-0">
                  {set.coverMedia?.imageUrl ? (
                    <img
                      src={set.coverMedia.imageUrl}
                      alt={set.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-muted-foreground text-xs">
                      Practice Set
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-serif text-lg font-medium text-foreground truncate">
                        {set.name}
                      </h3>
                      <span
                        className={cn(
                          'rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize shrink-0',
                          STATUS_BADGE_STYLES[set.publicationStatus]
                        )}
                      >
                        {set.publicationStatus}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                      {set.purpose}
                    </p>

                    <p className="text-[11px] text-primary mt-1.5">
                      {YOGA_DIFFICULTY_LABELS[set.difficulty]} · {set.poseCount} poses ·{' '}
                      {formatYogaDuration(set.totalDurationSeconds)}
                    </p>

                    {set.hasUnavailablePoses && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-amber-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Contains {set.unavailablePoseIds?.length || 1} unavailable pose(s)
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-2 border-t border-border/20">
                    <Link href={`/yoga/sets/${set.id}/edit`}>
                      <Button size="sm" variant="outline">
                        <Edit3 className="h-3.5 w-3.5 mr-1" />
                        Edit Sequence
                      </Button>
                    </Link>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={
                        actionLoadingId === set.id ||
                        (set.publicationStatus !== 'published' && Boolean(set.hasUnavailablePoses))
                      }
                      onClick={() =>
                        handlePublishToggle('set', set.id, set.publicationStatus)
                      }
                    >
                      <Send className="h-3.5 w-3.5 mr-1" />
                      {set.publicationStatus === 'published' ? 'Unpublish' : 'Publish'}
                    </Button>
                    {set.publicationStatus !== 'archived' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setDeleteTarget({
                            type: 'set',
                            id: set.id,
                            name: set.name,
                            mode: 'archive',
                          })
                        }
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-400 hover:text-red-300"
                      onClick={() =>
                        setDeleteTarget({
                          type: 'set',
                          id: set.id,
                          name: set.name,
                          mode: 'delete',
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={
          deleteTarget?.mode === 'archive'
            ? `Archive ${deleteTarget.name}?`
            : `Delete ${deleteTarget?.name}?`
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {deleteTarget?.mode === 'archive'
              ? 'Archiving hides this item from the mobile app without deleting its record or media.'
              : 'Permanent deletion removes the Firestore document and safely deletes its uploaded Firebase Storage media.'}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={deleteTarget?.mode === 'archive' ? 'secondary' : 'danger'}
              disabled={Boolean(actionLoadingId)}
              onClick={confirmArchiveOrDelete}
            >
              {actionLoadingId ? 'Processing...' : 'Confirm'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
