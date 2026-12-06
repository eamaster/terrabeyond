import type {
  DeliveryFreshnessStatus,
  QuantifiedValue,
  ScientificClassification,
} from '@terrabeyond/domain';

const CLASSIFICATION_STYLES: Record<
  ScientificClassification,
  { label: string; symbol: string; toneClass: string }
> = {
  observed: {
    label: 'Observed',
    symbol: '●',
    toneClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  derived: {
    label: 'Derived',
    symbol: '◆',
    toneClass: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  calculated: {
    label: 'Calculated',
    symbol: '▲',
    toneClass: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
  },
  modelled: {
    label: 'Modelled',
    symbol: '◈',
    toneClass: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  },
  predicted: {
    label: 'Predicted',
    symbol: '▹',
    toneClass: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  hypothesised: {
    label: 'Hypothesised',
    symbol: '◇',
    toneClass: 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  unknown: {
    label: 'Unknown',
    symbol: '?',
    toneClass: 'border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  },
};

export function ClassificationBadge({
  classification,
}: {
  classification: ScientificClassification;
}) {
  const cfg = CLASSIFICATION_STYLES[classification];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium tracking-wide ${cfg.toneClass}`}
      title={`Scientific classification: ${cfg.label}`}
    >
      <span aria-hidden="true">{cfg.symbol}</span>
      <span>{cfg.label}</span>
    </span>
  );
}

const FRESHNESS_STYLES: Record<DeliveryFreshnessStatus, { label: string; toneClass: string }> = {
  near_real_time: {
    label: 'Near-Real-Time',
    toneClass: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  recently_published: {
    label: 'Recently Published',
    toneClass: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
  },
  historical_observation: {
    label: 'Historical Observation',
    toneClass: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  },
  cached: {
    label: 'Cached',
    toneClass: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  stale: {
    label: 'Stale Cache',
    toneClass: 'border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-200',
  },
  reference_texture: {
    label: 'Reference Texture',
    toneClass: 'border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  },
  unavailable: {
    label: 'Unavailable',
    toneClass: 'border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  not_applicable: {
    label: 'Not Applicable',
    toneClass: 'border-slate-500/40 bg-slate-500/10 text-slate-600 dark:text-slate-400',
  },
};

export function FreshnessBadge({ status }: { status: DeliveryFreshnessStatus }) {
  const cfg = FRESHNESS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${cfg.toneClass}`}
      title={`Delivery & freshness status: ${cfg.label}`}
      data-testid={`freshness-badge-${status}`}
    >
      {cfg.label}
    </span>
  );
}

export function formatQuantifiedValueText(q: QuantifiedValue): string {
  if (q.status !== 'available') {
    return q.status === 'not_applicable'
      ? 'Not Applicable'
      : q.status === 'unavailable'
        ? 'Unavailable'
        : 'Unknown';
  }
  const abs = Math.abs(q.value);
  const formatted =
    abs >= 1e6 || (abs > 0 && abs < 1e-3)
      ? q.value.toExponential(3)
      : Number.isInteger(q.value)
        ? q.value.toLocaleString('en-US')
        : q.value.toPrecision(4);
  return `${formatted} ${q.unit}`;
}

export function QuantifiedValueDisplay({
  value,
  showClassification = true,
}: {
  value: QuantifiedValue;
  showClassification?: boolean;
}) {
  if (value.status !== 'available') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-300"
        title={value.reason}
      >
        <span className="font-mono font-semibold">{formatQuantifiedValueText(value)}</span>
        <span className="text-[11px] opacity-80">({value.reason})</span>
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="font-mono text-sm font-semibold tabular-nums">
        {formatQuantifiedValueText(value)}
      </span>
      {value.uncertainty ? (
        <span className="text-xs text-slate-600 dark:text-slate-400">
          {value.uncertainty.plusMinus !== undefined
            ? `± ${value.uncertainty.plusMinus} ${value.uncertainty.unit}`
            : value.uncertainty.notes}
        </span>
      ) : null}
      {showClassification ? <ClassificationBadge classification={value.classification} /> : null}
    </span>
  );
}
