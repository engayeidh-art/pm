import React from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Download,
  FileSpreadsheet,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { SyncIndicatorState } from '../types';

interface SyncIndicatorProps {
  state: SyncIndicatorState;
  fileName?: string;
  pendingCount: number;
  onAction: () => void;
  compact?: boolean;
}

export function SyncIndicator({
  state,
  fileName,
  pendingCount,
  onAction,
  compact = false,
}: SyncIndicatorProps) {
  const getVisual = () => {
    switch (state) {
      case 'saved':
        return {
          icon: <Check className="w-3.5 h-3.5 text-[#15803D] shrink-0" />,
          label: 'محفوظ في الملف ✓',
          sub: fileName || 'ملف الإكسل',
          tone: 'text-[#15803D] hover:bg-[#15803D]/[0.06]',
        };
      case 'pending':
        return {
          icon: <Clock className="w-3.5 h-3.5 text-[#B45309] shrink-0" />,
          label: pendingCount > 0 ? `بانتظار الحفظ (${pendingCount})` : 'بانتظار الحفظ',
          sub: 'حفظ تلقائي خلال ثانيتين',
          tone: 'text-[#B45309] hover:bg-[#B45309]/[0.06]',
        };
      case 'saving':
        return {
          icon: <RefreshCw className="w-3.5 h-3.5 text-[#0055D4] animate-spin shrink-0" />,
          label: 'جاري الحفظ في الملف...',
          sub: fileName || '',
          tone: 'text-[#0055D4]',
        };
      case 'locked':
        return {
          icon: <Lock className="w-3.5 h-3.5 text-[#C81E1E] shrink-0" />,
          label: 'مقفول في Excel — أعد المحاولة',
          sub: 'سكّر الملف في Excel',
          tone: 'text-[#C81E1E] bg-[#C81E1E]/[0.06] hover:bg-[#C81E1E]/[0.11]',
        };
      case 'permission_needed':
        return {
          icon: <AlertTriangle className="w-3.5 h-3.5 text-[#B45309] shrink-0" />,
          label: 'فعّل صلاحية الملف',
          sub: fileName || 'إعادة الربط',
          tone: 'text-[#B45309] bg-[#B45309]/[0.07] hover:bg-[#B45309]/[0.12]',
        };
      case 'external_changed':
        return {
          icon: <RefreshCw className="w-3.5 h-3.5 text-[#0055D4] shrink-0" />,
          label: 'تحديث خارجي في الإكسل',
          sub: 'اضغط للمراجعة والدمج',
          tone: 'text-[#0055D4] bg-[#0055D4]/[0.08] hover:bg-[#0055D4]/[0.12]',
        };
      case 'manual_fallback':
        return {
          icon: <Download className="w-3.5 h-3.5 text-[#1D1D1F] shrink-0" />,
          label: pendingCount > 0 ? `تصدير التعديلات (${pendingCount})` : 'تصدير الإكسل',
          sub: fileName || 'وضع التصدير اليدوي',
          tone: 'text-[#1D1D1F] hover:bg-black/[0.04]',
        };
      default:
        return {
          icon: <FileSpreadsheet className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />,
          label: 'اربط ملف إكسل',
          sub: 'غير مربوط بملف محلي',
          tone: 'text-[#6E6E73] hover:bg-black/[0.04]',
        };
    }
  };

  const visual = getVisual();

  if (compact) {
    return (
      <button
        type="button"
        onClick={onAction}
        className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${visual.tone}`}
        title={visual.sub}
      >
        {visual.icon}
        <span className="max-w-[140px] truncate">{visual.label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onAction}
      className={`w-full flex items-center gap-3 min-h-[48px] px-3 py-2.5 rounded-xl border border-black/[0.06] text-right transition-colors ${visual.tone}`}
    >
      {visual.icon}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold truncate">{visual.label}</div>
        {visual.sub && (
          <div className="text-[11px] text-[#6E6E73] truncate mt-0.5">{visual.sub}</div>
        )}
      </div>
    </button>
  );
}
