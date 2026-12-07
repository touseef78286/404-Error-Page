import { ChevronDown, ChevronUp, Compass, RotateCcw, Volume2, VolumeX, Waves } from 'lucide-react';
import { CameraViewId } from '../engine/types';

interface ControlDockProps {
  activeView: CameraViewId;
  soundEnabled: boolean;
  motionSupported: boolean;
  motionGranted: boolean;
  collapsed: boolean;
  onSelectView: (view: CameraViewId) => void;
  onStirWater: () => void;
  onToggleSound: () => void;
  onRequestMotion: () => void;
  onReset: () => void;
  onToggleCollapse: () => void;
}

const VIEW_OPTIONS: { id: CameraViewId; label: string }[] = [
  { id: 'overview', label: 'Reef' },
  { id: 'surface', label: 'Surface' },
  { id: 'seabed', label: 'Seabed' },
];

export function ControlDock({
  activeView,
  soundEnabled,
  motionSupported,
  motionGranted,
  collapsed,
  onSelectView,
  onStirWater,
  onToggleSound,
  onRequestMotion,
  onReset,
  onToggleCollapse,
}: ControlDockProps) {
  return (
    <div
      className="pointer-events-none fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center transition-transform duration-200 ease-out"
      style={{
        maxWidth: 'min(940px, 94vw)',
        transform: collapsed ? 'translate(-50%, calc(100% - 34px))' : 'translate(-50%, 0)',
      }}
    >
      {/* Collapse / Expand tab */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Show controls' : 'Hide controls'}
        className="pointer-events-auto ocean-focus mb-1.5 flex cursor-pointer items-center gap-1.5 rounded-md border border-[#8ce0ee]/20 bg-[#041b28]/88 px-3 py-1 text-[11px] font-medium text-[#b5dce4] transition-colors duration-150 hover:border-[#8ce0ee]/45 hover:text-[#eefafd] whitespace-nowrap shrink-0"
      >
        {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        <span>{collapsed ? 'Show Controls' : 'Hide Controls'}</span>
      </button>

      {/* Main horizontal dock (solid translucent rgba, no backdrop-filter over WebGL) */}
      <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[#8ce0ee]/18 bg-[#041b28]/88 px-3 py-2 shadow-[0_12px_36px_rgba(1,10,16,0.55)] sm:flex-nowrap sm:gap-3 sm:px-4">
        {/* Camera viewpoint segmented control */}
        <div
          role="group"
          aria-label="Camera viewpoints"
          className="flex items-center gap-1 rounded-lg bg-[#02121b]/80 p-1"
        >
          {VIEW_OPTIONS.map((v) => {
            const active = activeView === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => onSelectView(v.id)}
                className={`ocean-focus cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
                  active
                    ? 'bg-[#0e4e63] text-[#f2fcfe]'
                    : 'text-[#9cc6d0] hover:text-[#e6f7fa]'
                }`}
              >
                {v.label}
              </button>
            );
          })}
        </div>

        <div className="hidden h-5 w-px bg-[#8ce0ee]/15 sm:block" aria-hidden="true" />

        {/* Environmental Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onStirWater}
            className="ocean-focus flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#8ce0ee]/20 bg-[#083042]/90 px-3 py-1.5 text-xs font-medium text-[#dff5f9] whitespace-nowrap shrink-0 transition-colors duration-150 hover:border-[#8ce0ee]/45 hover:bg-[#0c3f56]"
          >
            <Waves className="h-3.5 w-3.5 text-[#75d5e6]" />
            <span>Stir Water</span>
          </button>

          {motionSupported && !motionGranted && (
            <button
              type="button"
              onClick={onRequestMotion}
              className="ocean-focus flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#8ce0ee]/20 bg-[#083042]/90 px-3 py-1.5 text-xs font-medium text-[#dff5f9] whitespace-nowrap shrink-0 transition-colors duration-150 hover:border-[#8ce0ee]/45 hover:bg-[#0c3f56]"
            >
              <Compass className="h-3.5 w-3.5 text-[#75d5e6]" />
              <span>Enable Motion</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleSound}
            aria-pressed={soundEnabled}
            className={`ocean-focus flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
              soundEnabled
                ? 'border-[#75d5e6]/50 bg-[#0d465b] text-[#f0fcfe]'
                : 'border-[#8ce0ee]/18 bg-[#083042]/80 text-[#b4dae3] hover:border-[#8ce0ee]/40 hover:text-[#eefafd]'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-[#75d5e6]" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-[#87b8c4]" />
            )}
            <span>Sound</span>
          </button>

          <button
            type="button"
            onClick={onReset}
            title="Restore equilibrium"
            className="ocean-focus flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#8ce0ee]/18 bg-[#083042]/80 px-3 py-1.5 text-xs font-medium text-[#b4dae3] whitespace-nowrap shrink-0 transition-colors duration-150 hover:border-[#8ce0ee]/40 hover:text-[#eefafd]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>
    </div>
  );
}
