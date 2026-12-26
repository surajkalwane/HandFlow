import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  CameraOff,
  Check,
  Layers,
  Pause,
} from 'lucide-react';
import type { NotchSettings } from '../types/handflow';

interface DynamicNotchProps {
  message: string | null;
  state: string;
  activeProfileName: string;
  activeRuleLabel: string;
  expanded: boolean;
  settings: NotchSettings;
}

function getNotchIcon(label: string) {
  switch (label) {
    case 'Next tab':
      return <ArrowRight className="w-4 h-4 text-white shrink-0" aria-hidden="true" />;
    case 'Previous tab':
      return <ArrowLeft className="w-4 h-4 text-white shrink-0" aria-hidden="true" />;
    case 'Recent tabs':
      return <Layers className="w-4 h-4 text-white shrink-0" aria-hidden="true" />;
    case 'Next application':
    case 'Previous application':
      return <AppWindow className="w-4 h-4 text-white shrink-0" aria-hidden="true" />;
    case 'Paused':
      return <Pause className="w-4 h-4 text-white shrink-0" aria-hidden="true" />;
    case 'Camera unavailable':
      return <CameraOff className="w-4 h-4 text-[#FCA5A5] shrink-0" aria-hidden="true" />;
    case 'Ready':
    default:
      return <Check className="w-4 h-4 text-[#86EFAC] shrink-0" aria-hidden="true" />;
  }
}

export function DynamicNotch({
  message,
  state,
  activeProfileName,
  activeRuleLabel,
  expanded,
  settings,
}: DynamicNotchProps) {
  if (!settings.enabled) {
    return null;
  }

  const displayLabel =
    message ||
    (state === 'Paused'
      ? 'Paused'
      : state === 'Camera unavailable'
        ? 'Camera unavailable'
        : state === 'Ready'
          ? 'Ready'
          : null);

  const isExpanded = expanded && displayLabel !== null;
  const durationMs =
    settings.animationSpeed === 'crisp'
      ? 180
      : settings.animationSpeed === 'relaxed'
        ? 360
        : settings.expansionDurationMs;

  const sizeMultiplier =
    settings.size === 'compact' ? 0.9 : settings.size === 'wide' ? 1.15 : 1;
  const idleWidth =
    settings.idleAppearance === 'hidden' && !isExpanded
      ? 0
      : Math.round((settings.idleAppearance === 'minimal' ? 92 : 126) * sizeMultiplier);
  const idleHeight =
    settings.idleAppearance === 'hidden' && !isExpanded
      ? 0
      : settings.idleAppearance === 'minimal'
        ? 12
        : 20;

  const expandedWidth = Math.round(284 * sizeMultiplier);
  const expandedHeight = 46;

  const alignClass =
    settings.position === 'secondary'
      ? 'left-6 md:left-auto md:right-16'
      : settings.position === 'active'
        ? 'left-1/2 -translate-x-1/2'
        : 'left-1/2 -translate-x-1/2';

  // Flat pure black notch flush to top edge, rounded bottom corners only, click-through.
  return (
    <div
      className={`fixed top-0 z-50 pointer-events-none select-none ${alignClass}`}
      aria-live="polite"
      aria-atomic="true"
      data-testid="dynamic-notch"
      data-expanded={isExpanded ? 'true' : 'false'}
      data-label={displayLabel || 'idle'}
    >
      <div
        className="bg-[#000000] text-white rounded-b-[14px] border-x border-b border-transparent dark:border-[#2E3545] flex items-center justify-center overflow-hidden"
        style={{
          width: isExpanded ? `${expandedWidth}px` : `${idleWidth}px`,
          height: isExpanded ? `${expandedHeight}px` : `${idleHeight}px`,
          opacity: settings.idleAppearance === 'hidden' && !isExpanded ? 0 : 1,
          transition: `width ${durationMs}ms cubic-bezier(0.34, 1.32, 0.64, 1), height ${durationMs}ms cubic-bezier(0.34, 1.32, 0.64, 1), opacity 180ms ease`,
        }}
      >
        {isExpanded && displayLabel ? (
          <div className="w-full px-4 flex items-center justify-between gap-3 whitespace-nowrap">
            <div className="flex items-center gap-2.5 min-w-0">
              {getNotchIcon(displayLabel)}
              <span className="text-[13px] font-medium text-white truncate">
                {displayLabel}
              </span>
            </div>
            <span className="text-[11px] text-[#B8C0CC] shrink-0 truncate max-w-[110px]">
              {activeRuleLabel || activeProfileName}
            </span>
          </div>
        ) : idleHeight >= 18 ? (
          <div className="w-10 h-[3px] bg-[#3E4656] rounded-[2px]" aria-hidden="true" />
        ) : null}
      </div>
    </div>
  );
}
