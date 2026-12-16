'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Dialog } from '@/components/ui/dialog';
import { adminDelete, adminGet, adminPost, adminPut } from '@/lib/adminApiClient';
import { cn } from '@/utils/cn';
import {
  Award,
  CheckCircle2,
  Plus,
  RefreshCw,
  Tag,
  Target,
  Trash2,
  Edit3,
  Power,
  Loader2,
} from 'lucide-react';

type TabKey = 'challenges' | 'badges' | 'coupons';

export default function EngagementAdminPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<TabKey>('challenges');
  const [loading, setLoading] = useState(true);

  const [challenges, setChallenges] = useState<any[]>([]);
  const [badges, setBadges] = useState<any[]>([]);
  const [coupons, setCoupons] = useState<any[]>([]);

  // Challenge modal state
  const [challengeModalOpen, setChallengeModalOpen] = useState(false);
  const [editingChallenge, setEditingChallenge] = useState<any | null>(null);
  const [cTitle, setCTitle] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cGoalCount, setCGoalCount] = useState('3');
  const [cGoalType, setCGoalType] = useState('meditation');
  const [cDurationDays, setCDurationDays] = useState('3');
  const [cStartDate, setCStartDate] = useState('');
  const [cEndDate, setCEndDate] = useState('');
  const [cInstructions, setCInstructions] = useState('');
  const [cBadgeId, setCBadgeId] = useState('');
  const [cStatus, setCStatus] = useState('draft');
  const [savingChallenge, setSavingChallenge] = useState(false);

  // Badge modal state
  const [badgeModalOpen, setBadgeModalOpen] = useState(false);
  const [bId, setBId] = useState('');
  const [bName, setBName] = useState('');
  const [bDesc, setBDesc] = useState('');
  const [bCriteriaLabel, setBCriteriaLabel] = useState('');
  const [bCriteriaType, setBCriteriaType] = useState('challenge_completed');
  const [bThreshold, setBThreshold] = useState('1');
  const [bIcon, setBIcon] = useState('✨');
  const [savingBadge, setSavingBadge] = useState(false);

  // Coupon modal state
  const [couponModalOpen, setCouponModalOpen] = useState(false);
  const [pTitle, setPTitle] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pCode, setPCode] = useState('');
  const [pExpiresAt, setPExpiresAt] = useState('');
  const [pEligibility, setPEligibility] = useState('none');
  const [pRequiredBadgeId, setPRequiredBadgeId] = useState('');
  const [pRequiredChallengeId, setPRequiredChallengeId] = useState('');
  const [pInstructions, setPInstructions] = useState('');
  const [savingCoupon, setSavingCoupon] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [chRes, bRes, cpRes] = await Promise.all([
        adminGet<any[]>('/api/challenges', { all: 'true' }),
        adminGet<any[]>('/api/badges'),
        adminGet<any[]>('/api/coupons', { all: 'true' }),
      ]);
      if (chRes.success && chRes.data) setChallenges(chRes.data);
      if (bRes.success && bRes.data) setBadges(bRes.data);
      if (cpRes.success && cpRes.data) setCoupons(cpRes.data);
    } catch (err: any) {
      toast(err.message || 'Failed to load engagement settings', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openCreateChallenge = () => {
    setEditingChallenge(null);
    setCTitle('');
    setCDesc('');
    setCGoalCount('3');
    setCGoalType('meditation');
    setCDurationDays('3');
    setCStartDate('');
    setCEndDate('');
    setCInstructions('');
    setCBadgeId('');
    setCStatus('draft');
    setChallengeModalOpen(true);
  };

  const openEditChallenge = (ch: any) => {
    setEditingChallenge(ch);
    setCTitle(ch.title || '');
    setCDesc(ch.description || '');
    setCGoalCount(String(ch.goalCount || 1));
    setCGoalType(ch.goalType || 'any_activity');
    setCDurationDays(String(ch.durationDays || 3));
    setCStartDate(ch.startDate ? ch.startDate.slice(0, 10) : '');
    setCEndDate(ch.endDate ? ch.endDate.slice(0, 10) : '');
    setCInstructions(ch.instructions || '');
    setCBadgeId(ch.badgeId || '');
    setCStatus(ch.publicationStatus || 'draft');
    setChallengeModalOpen(true);
  };

  const handleSaveChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingChallenge(true);
    try {
      const payload = {
        title: cTitle,
        description: cDesc,
        goalCount: Number(cGoalCount) || 1,
        goalType: cGoalType,
        durationDays: Number(cDurationDays) || 3,
        startDate: cStartDate ? new Date(`${cStartDate}T00:00:00Z`).toISOString() : null,
        endDate: cEndDate ? new Date(`${cEndDate}T23:59:59Z`).toISOString() : null,
        instructions: cInstructions,
        badgeId: cBadgeId || null,
        publicationStatus: cStatus,
      };
      const res = editingChallenge
        ? await adminPut(`/api/challenges/${editingChallenge.id}`, payload)
        : await adminPost('/api/challenges', payload);

      if (res.success) {
        toast(editingChallenge ? 'Challenge updated' : 'Challenge created', 'success');
        setChallengeModalOpen(false);
        loadAll();
      } else {
        toast(res.error || 'Failed to save challenge', 'error');
      }
    } finally {
      setSavingChallenge(false);
    }
  };

  const handleToggleChallengePublish = async (ch: any) => {
    const nextStatus = ch.publicationStatus === 'published' ? 'draft' : 'published';
    const res = await adminPut(`/api/challenges/${ch.id}`, { publicationStatus: nextStatus });
    if (res.success) {
      toast(`Challenge ${nextStatus === 'published' ? 'published' : 'unpublished'}`, 'success');
      loadAll();
    } else {
      toast(res.error || 'Failed to update challenge status', 'error');
    }
  };

  const handleDeleteChallenge = async (id: string) => {
    const res = await adminDelete(`/api/challenges/${id}`);
    if (res.success) {
      toast('Challenge deleted', 'success');
      loadAll();
    } else {
      toast(res.error || 'Failed to delete challenge', 'error');
    }
  };

  const handleSaveBadge = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBadge(true);
    try {
      const res = await adminPost('/api/badges', {
        id: bId,
        name: bName,
        description: bDesc,
        criteriaLabel: bCriteriaLabel,
        criteriaType: bCriteriaType,
        threshold: Number(bThreshold) || 1,
        icon: bIcon || '✨',
        isActive: true,
      });
      if (res.success) {
        toast('Badge saved', 'success');
        setBadgeModalOpen(false);
        loadAll();
      } else {
        toast(res.error || 'Failed to save badge', 'error');
      }
    } finally {
      setSavingBadge(false);
    }
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCoupon(true);
    try {
      const res = await adminPost('/api/coupons', {
        title: pTitle,
        description: pDesc,
        code: pCode,
        expiresAt: pExpiresAt ? new Date(`${pExpiresAt}T23:59:59Z`).toISOString() : '',
        eligibilityRule: pEligibility,
        requiredBadgeId: pEligibility === 'badge_required' ? pRequiredBadgeId : null,
        requiredChallengeId: pEligibility === 'challenge_completed' ? pRequiredChallengeId : null,
        instructions: pInstructions,
        isActive: true,
      });
      if (res.success) {
        toast('Coupon created', 'success');
        setCouponModalOpen(false);
        loadAll();
      } else {
        toast(res.error || 'Failed to create coupon', 'error');
      }
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleCoupon = async (cp: any) => {
    const res = await adminPut(`/api/coupons/${cp.id}`, { isActive: !cp.isActive });
    if (res.success) {
      toast(`Offer ${cp.isActive ? 'disabled' : 'enabled'}`, 'success');
      loadAll();
    } else {
      toast(res.error || 'Failed to update coupon', 'error');
    }
  };

  return (
    <div className="space-y-6 select-none">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="font-serif text-3xl font-medium tracking-wide text-foreground/90">
            Wellbeing Engagement
          </h2>
          <p className="text-secondary-foreground text-sm mt-1">
            Manage optional wellbeing challenges, meaningful badges, and approved reward offers.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={loadAll}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
          {activeTab === 'challenges' && (
            <Button variant="primary" size="sm" onClick={openCreateChallenge}>
              <Plus className="h-4 w-4 mr-2" />
              New Challenge
            </Button>
          )}
          {activeTab === 'badges' && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setBId('');
                setBName('');
                setBDesc('');
                setBCriteriaLabel('');
                setBCriteriaType('challenge_completed');
                setBThreshold('1');
                setBIcon('✨');
                setBadgeModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              Configure Badge
            </Button>
          )}
          {activeTab === 'coupons' && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setPTitle('');
                setPDesc('');
                setPCode('');
                setPExpiresAt('');
                setPEligibility('none');
                setPRequiredBadgeId('');
                setPRequiredChallengeId('');
                setPInstructions('');
                setCouponModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              New Coupon
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-border/20 pb-2">
        {[
          { key: 'challenges', label: 'Challenges', icon: Target, count: challenges.length },
          { key: 'badges', label: 'Badges', icon: Award, count: badges.length },
          { key: 'coupons', label: 'Approved Coupons', icon: Tag, count: coupons.length },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key as TabKey)}
              className={cn(
                'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all',
                active
                  ? 'bg-primary/15 text-primary border border-primary/30'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              <span className="text-xs opacity-70">({tab.count})</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="py-12 flex items-center justify-center text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          <span>Loading engagement configuration...</span>
        </div>
      ) : (
        <>
          {activeTab === 'challenges' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {challenges.length === 0 ? (
                <Card className="col-span-full border-border/20">
                  <CardContent className="p-8 text-center text-sm text-muted-foreground">
                    No challenges configured yet. Click &ldquo;New Challenge&rdquo; to create one.
                  </CardContent>
                </Card>
              ) : (
                challenges.map((ch) => (
                  <Card key={ch.id} className="border-border/20">
                    <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
                      <div>
                        <CardTitle className="text-lg font-serif">{ch.title}</CardTitle>
                        <p className="text-xs text-muted-foreground mt-1">{ch.description}</p>
                      </div>
                      <span
                        className={cn(
                          'px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase border',
                          ch.publicationStatus === 'published'
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            : 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30'
                        )}
                      >
                        {ch.publicationStatus}
                      </span>
                    </CardHeader>
                    <CardContent className="space-y-3 text-xs">
                      <div className="text-muted-foreground">
                        Goal: <strong className="text-foreground">{ch.goalCount}</strong> ({ch.goalType}) ·{' '}
                        Duration: <strong className="text-foreground">{ch.durationDays}d</strong>
                        {ch.badgeId ? ` · Badge: ${ch.badgeId}` : ''}
                      </div>
                      <div className="flex items-center gap-2 pt-2 border-t border-border/10">
                        <Button variant="secondary" size="sm" onClick={() => openEditChallenge(ch)}>
                          <Edit3 className="h-3.5 w-3.5 mr-1.5" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleToggleChallengePublish(ch)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                          {ch.publicationStatus === 'published' ? 'Unpublish' : 'Publish'}
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => handleDeleteChallenge(ch.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          )}

          {activeTab === 'badges' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {badges.map((b) => (
                <Card key={b.id} className="border-border/20">
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-2xl">{b.icon || '✨'}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{b.id}</span>
                    </div>
                    <h4 className="font-serif text-base font-semibold">{b.name}</h4>
                    <p className="text-xs text-muted-foreground">{b.description}</p>
                    <div className="text-[11px] text-primary pt-1">
                      Criteria: {b.criteriaLabel}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {activeTab === 'coupons' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {coupons.length === 0 ? (
                <Card className="col-span-full border-border/20">
                  <CardContent className="p-8 text-center text-sm text-muted-foreground">
                    No approved coupons configured. The mobile app keeps the coupon section hidden until valid offers exist.
                  </CardContent>
                </Card>
              ) : (
                coupons.map((cp) => (
                  <Card key={cp.id} className="border-border/20">
                    <CardContent className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between">
                        <div>
                          <h4 className="font-serif text-base font-semibold">{cp.title}</h4>
                          <p className="text-muted-foreground mt-0.5">{cp.description}</p>
                        </div>
                        <span className="font-mono px-2 py-1 rounded bg-primary/15 text-primary border border-primary/30">
                          {cp.code}
                        </span>
                      </div>
                      <div className="text-muted-foreground">
                        Expires: <strong className="text-foreground">{cp.expiresAt?.slice(0, 10)}</strong> ·
                        Rule: <strong className="text-foreground">{cp.eligibilityRule}</strong>
                      </div>
                      <div className="flex items-center gap-2 pt-2 border-t border-border/10">
                        <Button variant="outline" size="sm" onClick={() => handleToggleCoupon(cp)}>
                          <Power className="h-3.5 w-3.5 mr-1.5" />
                          {cp.isActive ? 'Disable Offer' : 'Enable Offer'}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* Challenge Modal */}
      <Dialog
        isOpen={challengeModalOpen}
        onClose={() => setChallengeModalOpen(false)}
        title={editingChallenge ? 'Edit Challenge' : 'Create Challenge'}
      >
        <form onSubmit={handleSaveChallenge} className="space-y-3 text-sm">
          <Input placeholder="Challenge title (e.g. 3-Day Meditation Practice)" value={cTitle} onChange={(e) => setCTitle(e.target.value)} required />
          <Input placeholder="Description" value={cDesc} onChange={(e) => setCDesc(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <Input type="number" min={1} placeholder="Goal count" value={cGoalCount} onChange={(e) => setCGoalCount(e.target.value)} />
            <Input type="number" min={1} placeholder="Duration (days)" value={cDurationDays} onChange={(e) => setCDurationDays(e.target.value)} />
          </div>
          <Select
            value={cGoalType}
            onChange={setCGoalType}
            options={[
              { value: 'meditation', label: 'Meditation / Sound' },
              { value: 'yoga', label: 'Yoga Practice' },
              { value: 'breathing', label: 'Breathing' },
              { value: 'distinct_days', label: 'Distinct Days' },
              { value: 'any_activity', label: 'Any Activity' },
            ]}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input type="date" value={cStartDate} onChange={(e) => setCStartDate(e.target.value)} />
            <Input type="date" value={cEndDate} onChange={(e) => setCEndDate(e.target.value)} />
          </div>
          <Input placeholder="Participation instructions" value={cInstructions} onChange={(e) => setCInstructions(e.target.value)} />
          <Select
            value={cBadgeId}
            onChange={setCBadgeId}
            options={[
              { value: '', label: 'No associated badge' },
              ...badges.map((b) => ({ value: b.id, label: `${b.icon || ''} ${b.name}` })),
            ]}
          />
          <Select
            value={cStatus}
            onChange={setCStatus}
            options={[
              { value: 'draft', label: 'Draft' },
              { value: 'published', label: 'Published' },
              { value: 'archived', label: 'Archived' },
            ]}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setChallengeModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={savingChallenge}>
              {savingChallenge ? 'Saving...' : 'Save Challenge'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Badge Modal */}
      <Dialog isOpen={badgeModalOpen} onClose={() => setBadgeModalOpen(false)} title="Configure Badge">
        <form onSubmit={handleSaveBadge} className="space-y-3 text-sm">
          <Input placeholder="Badge ID (e.g. calm_3day_finisher)" value={bId} onChange={(e) => setBId(e.target.value)} required />
          <Input placeholder="Badge Name" value={bName} onChange={(e) => setBName(e.target.value)} required />
          <Input placeholder="Description" value={bDesc} onChange={(e) => setBDesc(e.target.value)} required />
          <Input placeholder="Earning criteria label" value={bCriteriaLabel} onChange={(e) => setBCriteriaLabel(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <Input placeholder="Icon emoji" value={bIcon} onChange={(e) => setBIcon(e.target.value)} />
            <Input type="number" min={1} placeholder="Threshold" value={bThreshold} onChange={(e) => setBThreshold(e.target.value)} />
          </div>
          <Select
            value={bCriteriaType}
            onChange={setBCriteriaType}
            options={[
              { value: 'challenge_completed', label: 'Challenge Completion' },
              { value: 'first_activity', label: 'First Activity' },
              { value: 'distinct_days', label: 'Distinct Days' },
              { value: 'distinct_items', label: 'Distinct Items' },
            ]}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setBadgeModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={savingBadge}>
              {savingBadge ? 'Saving...' : 'Save Badge'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Coupon Modal */}
      <Dialog isOpen={couponModalOpen} onClose={() => setCouponModalOpen(false)} title="Create Approved Coupon">
        <form onSubmit={handleSaveCoupon} className="space-y-3 text-sm">
          <Input placeholder="Offer Title" value={pTitle} onChange={(e) => setPTitle(e.target.value)} required />
          <Input placeholder="Offer Description" value={pDesc} onChange={(e) => setPDesc(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <Input placeholder="Coupon Code (e.g. NIRVAHA15)" value={pCode} onChange={(e) => setPCode(e.target.value.toUpperCase())} required />
            <Input type="date" value={pExpiresAt} onChange={(e) => setPExpiresAt(e.target.value)} required />
          </div>
          <Select
            value={pEligibility}
            onChange={setPEligibility}
            options={[
              { value: 'none', label: 'Open to signed-in users' },
              { value: 'badge_required', label: 'Requires specific badge' },
              { value: 'challenge_completed', label: 'Requires completed challenge' },
            ]}
          />
          {pEligibility === 'badge_required' && (
            <Select
              value={pRequiredBadgeId}
              onChange={setPRequiredBadgeId}
              options={[
                { value: '', label: 'Select required badge...' },
                ...badges.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          )}
          {pEligibility === 'challenge_completed' && (
            <Select
              value={pRequiredChallengeId}
              onChange={setPRequiredChallengeId}
              options={[
                { value: '', label: 'Select required challenge...' },
                ...challenges.map((c) => ({ value: c.id, label: c.title })),
              ]}
            />
          )}
          <Input placeholder="Redemption instructions" value={pInstructions} onChange={(e) => setPInstructions(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setCouponModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={savingCoupon}>
              {savingCoupon ? 'Saving...' : 'Create Coupon'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
