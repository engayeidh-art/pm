import React from 'react';
import {
  Box,
  Cable,
  Cpu,
  Gauge,
  Layers,
  Power,
  Radio,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { ComponentIconKey, TestStatus } from '../types';

export function ComponentTypeIcon({
  icon,
  className = 'w-4 h-4',
}: {
  icon: ComponentIconKey;
  className?: string;
}) {
  switch (icon) {
    case 'panel':
      return <Server className={className} />;
    case 'cable':
      return <Cable className={className} />;
    case 'device':
      return <Cpu className={className} />;
    case 'loop':
      return <Radio className={className} />;
    case 'bulk':
      return <Layers className={className} />;
    case 'transformer':
      return <Power className={className} />;
    case 'breaker':
      return <ShieldAlert className={className} />;
    case 'sensor':
      return <Gauge className={className} />;
    default:
      return <Box className={className} />;
  }
}

export const ICON_OPTIONS: { key: ComponentIconKey; label: string }[] = [
  { key: 'panel', label: 'لوحة' },
  { key: 'cable', label: 'كيبل' },
  { key: 'device', label: 'جهاز' },
  { key: 'loop', label: 'لوب' },
  { key: 'bulk', label: 'كمية' },
  { key: 'transformer', label: 'محول' },
  { key: 'breaker', label: 'قاطع' },
  { key: 'sensor', label: 'حساس' },
];

export function getStatusVisual(status: TestStatus): {
  text: string;
  bg: string;
  border: string;
  symbol: string;
} {
  switch (status) {
    case 'passed':
      return {
        text: 'text-[#15803D]',
        bg: 'bg-[#15803D]/[0.07]',
        border: 'border-[#15803D]/25',
        symbol: '✓',
      };
    case 'ready':
      return {
        text: 'text-[#0055D4]',
        bg: 'bg-[#0055D4]/[0.07]',
        border: 'border-[#0055D4]/25',
        symbol: '●',
      };
    case 'in_progress':
      return {
        text: 'text-[#0F766E]',
        bg: 'bg-[#0F766E]/[0.08]',
        border: 'border-[#0F766E]/25',
        symbol: '◐',
      };
    case 'na':
      return {
        text: 'text-[#86868B]',
        bg: 'bg-black/[0.03]',
        border: 'border-black/[0.08]',
        symbol: '—',
      };
    case 'invited':
      return {
        text: 'text-[#4338CA]',
        bg: 'bg-[#4338CA]/[0.07]',
        border: 'border-[#4338CA]/25',
        symbol: '↗',
      };
    case 'done':
      return {
        text: 'text-[#0F766E]',
        bg: 'bg-[#0F766E]/[0.07]',
        border: 'border-[#0F766E]/25',
        symbol: '◐',
      };
    case 'failed':
      return {
        text: 'text-[#C81E1E]',
        bg: 'bg-[#C81E1E]/[0.08]',
        border: 'border-[#C81E1E]/30',
        symbol: '✕',
      };
    case 'retest':
      return {
        text: 'text-[#B45309]',
        bg: 'bg-[#B45309]/[0.08]',
        border: 'border-[#B45309]/30',
        symbol: '↺',
      };
    default:
      return {
        text: 'text-[#6E6E73]',
        bg: 'bg-black/[0.025]',
        border: 'border-black/[0.09]',
        symbol: '○',
      };
  }
}

export function ProgressRing({
  percent,
  size = 44,
  strokeWidth = 3.5,
  blocked = false,
}: {
  percent: number;
  size?: number;
  strokeWidth?: number;
  blocked?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (clamped / 100) * circumference;
  const strokeColor = blocked
    ? '#B45309'
    : clamped === 100
      ? '#15803D'
      : '#0055D4';

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(29, 29, 31, 0.08)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 220ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      </svg>
      <span className="absolute text-[11px] font-semibold tabular-nums text-[#1D1D1F]">
        {clamped}%
      </span>
    </div>
  );
}
