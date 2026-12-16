export type EngagementContentType =
  | 'audio'
  | 'video'
  | 'yoga'
  | 'meditation'
  | 'breathing'
  | 'wisdom';

export interface BadgeDefinition {
  id: string;
  name: string;
  description: string;
  criteriaLabel: string;
  criteriaType:
    | 'first_activity'
    | 'distinct_days'
    | 'distinct_items'
    | 'category_first'
    | 'challenge_completed';
  threshold: number;
  targetCategory?: EngagementContentType;
  icon: string;
  isActive: boolean;
}

export const DEFAULT_BADGE_CATALOG: BadgeDefinition[] = [
  {
    id: 'first_step',
    name: 'First Step',
    description: 'Completed your first eligible wellbeing activity.',
    criteriaLabel: 'Complete 1 eligible wellbeing activity',
    criteriaType: 'first_activity',
    threshold: 1,
    icon: '🌱',
    isActive: true,
  },
  {
    id: 'consistency_3d',
    name: 'Consistency',
    description: 'Showed up for your wellbeing across 3 different days.',
    criteriaLabel: 'Complete activities on 3 different days',
    criteriaType: 'distinct_days',
    threshold: 3,
    icon: '🌿',
    isActive: true,
  },
  {
    id: 'explorer_5',
    name: 'Explorer',
    description: 'Explored and completed 5 different wellbeing experiences.',
    criteriaLabel: 'Complete 5 different eligible content items',
    criteriaType: 'distinct_items',
    threshold: 5,
    icon: '🧭',
    isActive: true,
  },
  {
    id: 'mindful_moment',
    name: 'Mindful Moment',
    description: 'Completed your first meditation or sound healing session.',
    criteriaLabel: 'Complete 1 meditation or sound session',
    criteriaType: 'category_first',
    threshold: 1,
    targetCategory: 'meditation',
    icon: '🪷',
    isActive: true,
  },
  {
    id: 'yoga_journey',
    name: 'Yoga Journey',
    description: 'Completed your first guided yoga practice.',
    criteriaLabel: 'Complete 1 eligible yoga practice',
    criteriaType: 'category_first',
    threshold: 1,
    targetCategory: 'yoga',
    icon: '🧘',
    isActive: true,
  },
];

export function meetsServerCompletionCriteria(input: {
  contentType: EngagementContentType;
  positionSeconds: number;
  durationSeconds: number;
  explicitComplete?: boolean;
  didJustFinish?: boolean;
}): boolean {
  const pos = Math.max(0, Number(input.positionSeconds || 0));
  const dur = Math.max(0, Number(input.durationSeconds || 0));

  if (input.contentType === 'yoga' || input.contentType === 'breathing') {
    if (input.explicitComplete) return true;
    if (dur > 0 && pos >= Math.max(15, dur * 0.85)) return true;
    return false;
  }

  if (input.didJustFinish) {
    return dur === 0 || pos >= Math.min(dur * 0.75, Math.max(10, dur - 3));
  }

  if (dur <= 0) {
    return Boolean(input.explicitComplete && pos >= 20);
  }

  const requiredSeconds =
    dur <= 30 ? Math.max(15, dur * 0.75) : Math.min(dur * 0.75, Math.max(20, dur - 5));

  return pos >= requiredSeconds;
}

export function safeDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}
