import { Download } from 'lucide-react';
import { StudioView } from '../types/clicker';

interface TopBarProps {
  activeView: StudioView;
  onSelectView: (view: StudioView) => void;
  onDownloadExtension: () => void;
  isPackaging: boolean;
}

export function TopBar({
  activeView,
  onSelectView,
  onDownloadExtension,
  isPackaging,
}: TopBarProps) {
  const navItems: { id: StudioView; label: string }[] = [
    { id: 'builder', label: 'Builder' },
    { id: 'simulator', label: 'Live Simulator' },
    { id: 'guide', label: 'Install Guide' },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[#262936] bg-[#0D0E12]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectView('builder');
          }}
          className="font-display text-lg font-bold tracking-tight text-[#F1F3F9] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] rounded-sm"
        >
          ChestClaim
        </a>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary navigation" className="flex items-center gap-6 overflow-x-auto">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`relative py-1 text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] rounded-sm ${
                  isActive ? 'text-[#F1F3F9]' : 'text-[#9CA3AF] hover:text-[#F1F3F9]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[#7C3AED]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onDownloadExtension}
            disabled={isPackaging}
            className="inline-flex items-center gap-2 rounded-md bg-[#7C3AED] px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#6D28D9] active:bg-[#5B21B6] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isPackaging ? 'Packaging...' : 'Download Extension'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
