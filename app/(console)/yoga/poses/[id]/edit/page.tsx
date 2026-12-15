'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { adminGet } from '@/lib/adminApiClient';
import { PoseForm } from '@/components/yoga/PoseForm';
import { Button } from '@/components/ui/button';
import type { YogaPose } from '@/types/yoga';
import { ArrowLeft, Loader2 } from 'lucide-react';

export default function EditYogaPosePage() {
  const params = useParams<{ id: string }>();
  const poseId = params?.id;
  const [pose, setPose] = useState<YogaPose | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!poseId) return;
    let active = true;
    adminGet<YogaPose>(`/api/yoga/poses/${poseId}`)
      .then((res) => {
        if (!active) return;
        if (!res.success || !res.data) {
          setError(res.error || 'Yoga pose not found.');
        } else {
          setPose(res.data);
        }
      })
      .catch(() => {
        if (active) setError('Failed to load yoga pose.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [poseId]);

  if (loading) {
    return (
      <div className="py-20 flex justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !pose) {
    return (
      <div className="py-12 space-y-4">
        <p className="text-sm text-red-400">{error || 'Pose unavailable.'}</p>
        <Link href="/yoga">
          <Button variant="outline">
            <ArrowLeft className="h-4 w-4 mr-1.5" />
            Back to Yoga Studio
          </Button>
        </Link>
      </div>
    );
  }

  return <PoseForm mode="edit" initialPose={pose} />;
}
