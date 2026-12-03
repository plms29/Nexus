'use client';
import { useMemo } from 'react';
import { buildWorkload } from '../lib/engine/workload';
import { useStore } from './useStore';

export function useWorkload() {
  const { reports, settings, tasks, workmap } = useStore();
  return useMemo(() => buildWorkload(reports, settings, tasks, workmap), [reports, settings, tasks, workmap]);
}
