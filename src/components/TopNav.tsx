import { CameraViewId } from '../engine/types';

interface TopNavProps {
  onHome: () => void;
  onExplore: () => void;
  activeView: CameraViewId;
}

export function TopNav({ onHome, onExplore, activeView }: TopNavProps) {
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-8 px-6 py-5 sm:px-10">
      {/* Zone 1: Single-element brand wordmark */}
      <a
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          onHome();
        }}
        className="pointer-events-auto ocean-focus font-display text-lg font-semibold tracking-tight text-[#e8f7fa] whitespace-nowrap shrink-0 transition-opacity duration-150 hover:opacity-85"
      >
        Abyssal
      </a>

      {/* Zone 2: Minimal navigation links */}
      <nav
        aria-label="Primary navigation"
        className="pointer-events-auto flex items-center gap-6 text-sm font-medium text-[#b9dce4]"
      >
        <button
          type="button"
          onClick={onHome}
          className={`ocean-focus whitespace-nowrap shrink-0 cursor-pointer border-b pb-0.5 transition-colors duration-150 ${
            activeView === 'overview'
              ? 'border-[#7bd8e8] text-[#f0fbfe]'
              : 'border-transparent hover:border-[#7bd8e8]/50 hover:text-[#f0fbfe]'
          }`}
        >
          Home
        </button>
        <button
          type="button"
          onClick={onExplore}
          className={`ocean-focus whitespace-nowrap shrink-0 cursor-pointer border-b pb-0.5 transition-colors duration-150 ${
            activeView !== 'overview'
              ? 'border-[#7bd8e8] text-[#f0fbfe]'
              : 'border-transparent hover:border-[#7bd8e8]/50 hover:text-[#f0fbfe]'
          }`}
        >
          Explore
        </button>
      </nav>

      {/* Zone 3: Single primary action */}
      <div className="pointer-events-auto shrink-0">
        <button
          type="button"
          onClick={onHome}
          className="ocean-focus whitespace-nowrap shrink-0 cursor-pointer rounded-lg border border-[#7ad5e6]/30 bg-[#073345]/85 px-4 py-2 text-xs font-medium tracking-wide text-[#e7f7fa] transition-colors duration-150 hover:border-[#8be2f2]/55 hover:bg-[#0b4257]/95"
        >
          Return Home
        </button>
      </div>
    </header>
  );
}
