import React from 'react';
import { Check, Lock } from 'lucide-react';
import { ComponentTest, ReviewCode, TestStatus, TestTemplate } from '../types';
import { getStageColor, STATUS_LABEL_MAP } from '../defaults';
import { TestEvaluation } from '../engine/dependencies';

export type VisualStageMode = 'planned' | 'submitted' | 'approved' | 'rejected' | 'na';

/**
 * Classifies a stage test into its clear Apple visual states:
 * - na: not applicable -> muted neutral slate
 * - rejected: failed / retest / Code C / Code D -> Apple crimson with border ring
 * - approved: passed -> solid stage color + ✓
 * - submitted: in_progress / invited / done -> half-filled stage color
 * - planned: not_started / ready -> faded translucent stage color
 */
export function resolveVisualStageMode(
  status: TestStatus,
  reviewCode: ReviewCode
): VisualStageMode {
  if (status === 'na') {
    return 'na';
  }
  if (
    status === 'failed' ||
    status === 'retest' ||
    reviewCode === 'C' ||
    reviewCode === 'D'
  ) {
    return 'rejected';
  }
  if (status === 'passed') {
    return 'approved';
  }
  if (status === 'in_progress' || status === 'invited' || status === 'done') {
    return 'submitted';
  }
  return 'planned';
}

/**
 * Computes inline CSS background/border/text styling for a calm Apple stage segment.
 */
export function getSegmentStyle(
  hexColor: string,
  mode: VisualStageMode
): {
  background: string;
  borderColor: string;
  textColor: string;
  ringClass: string;
} {
  if (mode === 'na') {
    return {
      background: 'rgba(142, 142, 147, 0.14)',
      borderColor: 'rgba(142, 142, 147, 0.28)',
      textColor: '#86868B',
      ringClass: '',
    };
  }
  if (mode === 'rejected') {
    return {
      background: '#D70015',
      borderColor: '#9B0010',
      textColor: '#FFFFFF',
      ringClass: 'ring-2 ring-[#D70015]/35',
    };
  }
  if (mode === 'approved') {
    return {
      background: hexColor,
      borderColor: hexColor,
      textColor: '#FFFFFF',
      ringClass: '',
    };
  }
  if (mode === 'submitted') {
    // Half-filled calm Apple bar (50% solid tint from start in RTL/LTR, 50% light wash)
    return {
      background: `linear-gradient(to left, ${hexColor} 50%, ${hexColor}26 50%)`,
      borderColor: `${hexColor}88`,
      textColor: '#1D1D1F',
      ringClass: '',
    };
  }
  // Planned / ready: faded calm tint
  return {
    background: `${hexColor}22`,
    borderColor: `${hexColor}44`,
    textColor: '#1D1D1F',
    ringClass: '',
  };
}

interface SegmentedStageBarProps {
  tests: ComponentTest[];
  templates?: TestTemplate[];
  testEvaluations?: Record<string, TestEvaluation>;
  onSelectTest: (test: ComponentTest) => void;
  compact?: boolean;
}

/**
 * Zero-horizontal-scroll Segmented Multi-Phase Bar.
 * Renders all stages of a component in one unified horizontal bar (equal-width flex/grid cells)
 * so engineers see every phase at a glance on both 390px mobile and desktop without side-scrolling.
 */
export function SegmentedStageBar({
  tests,
  templates,
  testEvaluations,
  onSelectTest,
  compact = false,
}: SegmentedStageBarProps) {
  const ordered = [...tests].sort((a, b) => a.order - b.order);

  if (ordered.length === 0) {
    return (
      <div className="text-[11px] text-[#86868B] py-1">
        لا توجد مراحل محددة لهذا النوع
      </div>
    );
  }

  return (
    <div
      className="grid w-full gap-1"
      style={{ gridTemplateColumns: `repeat(${ordered.length}, minmax(0, 1fr))` }}
      role="group"
      aria-label="شريط المراحل"
    >
      {ordered.map((test, idx) => {
        const color = getStageColor(test, templates, idx);
        const mode = resolveVisualStageMode(test.status, test.reviewCode);
        const style = getSegmentStyle(color, mode);
        const ev = testEvaluations?.[test.id];
        const isBlocked = Boolean(ev?.isBlocked && test.status !== 'passed');

        const roundedEdge =
          ordered.length === 1
            ? 'rounded-lg'
            : idx === 0
              ? 'rounded-r-lg rounded-l-[4px]'
              : idx === ordered.length - 1
                ? 'rounded-l-lg rounded-r-[4px]'
                : 'rounded-[4px]';

        const tooltip = [
          test.name,
          STATUS_LABEL_MAP[test.status],
          test.wirNumber ? `WIR: ${test.wirNumber}` : '',
          test.reviewCode ? `Code ${test.reviewCode}` : '',
          isBlocked ? 'محجوب بارتباط سابق' : '',
        ]
          .filter(Boolean)
          .join(' · ');

        return (
          <button
            key={test.id}
            type="button"
            title={tooltip}
            onClick={(e) => {
              e.stopPropagation();
              onSelectTest(test);
            }}
            style={{
              background: style.background,
              borderColor: style.borderColor,
              color: style.textColor,
            }}
            className={`group relative flex items-center justify-center gap-1 px-1.5 border transition-all duration-150 hover:brightness-95 active:scale-[0.98] min-w-0 overflow-hidden ${roundedEdge} ${
              compact ? 'min-h-[34px]' : 'min-h-[44px]'
            } ${style.ringClass}`}
          >
            {mode === 'approved' && (
              <Check className="w-3 h-3 shrink-0 stroke-[2.75]" aria-hidden="true" />
            )}
            {isBlocked && mode !== 'rejected' && (
              <Lock className="w-2.5 h-2.5 shrink-0 opacity-75" aria-hidden="true" />
            )}
            <span
              className={`truncate text-[10.5px] sm:text-[11px] font-semibold leading-none ${
                mode === 'submitted'
                  ? 'bg-white/80 text-[#1D1D1F] px-1 py-0.5 rounded'
                  : ''
              }`}
            >
              {test.name}
            </span>
            {test.reviewCode && mode === 'rejected' && (
              <span className="text-[9.5px] font-mono font-bold shrink-0 opacity-95">
                {test.reviewCode}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
