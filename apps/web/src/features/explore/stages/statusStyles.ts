import type { FeasibilityState } from '@terrabeyond/domain';

export const FEASIBILITY_STATE_BADGE: Record<FeasibilityState, string> = {
  satisfied_within_model: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  unsatisfied: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  unsupported: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  unknown: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  not_applicable: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
};
