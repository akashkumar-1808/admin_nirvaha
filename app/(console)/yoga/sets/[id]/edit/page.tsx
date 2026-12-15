'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { adminGet } from '@/lib/adminApiClient';
import { PracticeSetForm } from '@/components/yoga/PracticeSetForm';
import { Button } from '@/components/ui/button';
import type { YogaPose, YogaPracticeSet } from '@/types/yoga';
import { ArrowLeft, Loader2 } from 'lucide-react';

type EditSetPayload = YogaPracticeSet & {
  resolvedPoses?: Record<string, YogaPose>;
  unavailablePoseIds?: string[];
};

export default function EditYogaSetPage() {
  const params = useParams<{ id: string }>();
  const setId = params?.id;
  const [setDoc, setSetDoc] = useState<EditSetPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!setId) return;
    let active = true;
    adminGet<EditSetPayload>(`/api/yoga/sets/${setId}`)
      .then((res) => {
        if (!active) return;
        if (!res.success || !res.data) {
          setError(res.error || 'Practice set not found.');
        } else {
          setSetDoc(res.data);
        }
      })
      .catch(() => {
        if (active) setError('Failed to load practice set.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [setId]);

  if (loading) {
    return (
      <div className="py-20 flex justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !setDoc) {
    return (
      <div className="py-12 space-y-4">
        <p className="text-sm text-red-400">{error || 'Practice set unavailable.'}</p>
        <Link href="/yoga">
          <Button variant="outline">
            <ArrowLeft className="h-4 w-4 mr-1.5" />
            Back to Yoga Studio
          </Button>
        </Link>
      </div>
    );
  }

  return <PracticeSetForm mode="edit" initialSet={setDoc} />;
}
