import { useMemo, useState } from 'react';
import { Check, Copy, Download, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  ClickerConfig,
  DEFAULT_CONFIG,
  DEFAULT_SELECTORS,
  ExportFormat,
} from '../types/clicker';
import {
  generateBookmarklet,
  generateConsoleSnippet,
  generateCoreScript,
  generateUserscript,
} from '../lib/generators';

interface ConfiguratorPanelProps {
  config: ClickerConfig;
  onChange: (next: ClickerConfig) => void;
  onDownloadExtension: () => void;
  isPackaging: boolean;
}

export function ConfiguratorPanel({
  config,
  onChange,
  onDownloadExtension,
  isPackaging,
}: ConfiguratorPanelProps) {
  const [exportTab, setExportTab] = useState<ExportFormat>('extension');
  const [newSelector, setNewSelector] = useState('');
  const [copied, setCopied] = useState(false);

  const codePreview = useMemo(() => {
    if (exportTab === 'extension') return generateCoreScript(config, 'extension');
    if (exportTab === 'userscript') return generateUserscript(config);
    return generateConsoleSnippet(config);
  }, [config, exportTab]);

  const bookmarkletHref = useMemo(() => generateBookmarklet(config), [config]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        exportTab === 'bookmarklet' ? bookmarkletHref : codePreview
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleDownloadUserscript = () => {
    const content = generateUserscript(config);
    const blob = new Blob([content], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'chestclaim-twitch.user.js';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddSelector = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSelector.trim();
    if (!trimmed) return;
    if (!config.customSelectors.includes(trimmed)) {
      onChange({
        ...config,
        customSelectors: [...config.customSelectors, trimmed],
      });
    }
    setNewSelector('');
  };

  const handleRemoveSelector = (sel: string) => {
    if (config.customSelectors.length <= 1) return;
    onChange({
      ...config,
      customSelectors: config.customSelectors.filter((s) => s !== sel),
    });
  };

  return (
    <section
      aria-label="Auto-Clicker Configuration and Export"
      className="flex flex-col rounded-lg border border-[#262936] bg-[#15171E]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#262936] px-5 py-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F1F3F9]">
            Auto-Clicker Configuration
          </h2>
          <p className="mt-0.5 text-xs text-[#9CA3AF]">
            Set default timing and selectors here — Chrome Extension popup also edits them live
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_CONFIG, customSelectors: [...DEFAULT_SELECTORS] })}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#262936] bg-[#1C1F28] px-3 py-1.5 text-xs font-medium text-[#D1D5DB] transition-colors duration-150 hover:bg-[#232734] hover:text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset Defaults</span>
        </button>
      </div>

      {/* Timing & Behavior Controls */}
      <div className="space-y-5 border-b border-[#262936] px-5 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <label htmlFor="min-delay" className="font-medium text-[#D1D5DB]">
                Minimum Delay
              </label>
              <span className="font-mono tabular-nums text-[#F1F3F9]">
                {config.minDelayMs} ms
              </span>
            </div>
            <input
              id="min-delay"
              type="range"
              min={100}
              max={3000}
              step={50}
              value={config.minDelayMs}
              onChange={(e) => {
                const nextMin = Number(e.target.value);
                onChange({
                  ...config,
                  minDelayMs: nextMin,
                  maxDelayMs: Math.max(nextMin, config.maxDelayMs),
                });
              }}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-sm bg-[#262936] accent-[#7C3AED]"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <label htmlFor="max-delay" className="font-medium text-[#D1D5DB]">
                Maximum Delay
              </label>
              <span className="font-mono tabular-nums text-[#F1F3F9]">
                {config.maxDelayMs} ms
              </span>
            </div>
            <input
              id="max-delay"
              type="range"
              min={200}
              max={5000}
              step={50}
              value={config.maxDelayMs}
              onChange={(e) => {
                const nextMax = Number(e.target.value);
                onChange({
                  ...config,
                  maxDelayMs: nextMax,
                  minDelayMs: Math.min(config.minDelayMs, nextMax),
                });
              }}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-sm bg-[#262936] accent-[#7C3AED]"
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <label htmlFor="poll-interval" className="block text-xs font-medium text-[#D1D5DB]">
              Fallback Scan Interval
            </label>
            <span className="text-xs text-[#9CA3AF]">
              Backup check if Twitch swaps channels without reload
            </span>
          </div>
          <select
            id="poll-interval"
            value={config.pollIntervalMs}
            onChange={(e) =>
              onChange({ ...config, pollIntervalMs: Number(e.target.value) })
            }
            className="rounded-md border border-[#262936] bg-[#0D0E12] px-3 py-2 font-mono text-xs tabular-nums text-[#F1F3F9] focus:border-[#7C3AED] focus:outline-none"
          >
            <option value={1500}>1500 ms</option>
            <option value={2500}>2500 ms (Recommended)</option>
            <option value={5000}>5000 ms</option>
            <option value={10000}>10000 ms</option>
          </select>
        </div>

        <div className="space-y-2.5 pt-1">
          <label className="flex cursor-pointer items-start gap-3 text-sm text-[#D1D5DB]">
            <input
              type="checkbox"
              checked={config.showOnPageBadge}
              onChange={(e) =>
                onChange({ ...config, showOnPageBadge: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-[#262936] bg-[#0D0E12] accent-[#7C3AED]"
            />
            <span>
              <span className="block text-xs font-medium text-[#F1F3F9]">
                Show claim notification toast on Twitch
              </span>
              <span className="block text-xs text-[#9CA3AF]">
                Briefly confirms each automated claim in the bottom-left corner
              </span>
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-3 text-sm text-[#D1D5DB]">
            <input
              type="checkbox"
              checked={config.playSoundCue}
              onChange={(e) =>
                onChange({ ...config, playSoundCue: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-[#262936] bg-[#0D0E12] accent-[#7C3AED]"
            />
            <span>
              <span className="block text-xs font-medium text-[#F1F3F9]">
                Play subtle audio chime on claim
              </span>
              <span className="block text-xs text-[#9CA3AF]">
                Uses Web Audio API with zero external audio files
              </span>
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-3 text-sm text-[#D1D5DB]">
            <input
              type="checkbox"
              checked={config.onlyWhenTabVisible}
              onChange={(e) =>
                onChange({ ...config, onlyWhenTabVisible: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-[#262936] bg-[#0D0E12] accent-[#7C3AED]"
            />
            <span>
              <span className="block text-xs font-medium text-[#F1F3F9]">
                Pause when Twitch tab is in background
              </span>
              <span className="block text-xs text-[#9CA3AF]">
                Leave unchecked to collect points while lurking in background tabs
              </span>
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-3 text-sm text-[#D1D5DB]">
            <input
              type="checkbox"
              checked={config.autoRecoverErrors}
              onChange={(e) =>
                onChange({ ...config, autoRecoverErrors: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-[#262936] bg-[#0D0E12] accent-[#7C3AED]"
            />
            <span>
              <span className="block text-xs font-medium text-[#F1F3F9]">
                Auto-recover stalled stream errors (#1000–#5000)
              </span>
              <span className="block text-xs text-[#9CA3AF]">
                Clicks Reload Player on Twitch network errors or safely refreshes if stuck
              </span>
            </span>
          </label>

          <div className="space-y-2 pt-0.5">
            <label className="flex cursor-pointer items-start gap-3 text-sm text-[#D1D5DB]">
              <input
                type="checkbox"
                checked={config.autoSwitchOffline}
                onChange={(e) =>
                  onChange({ ...config, autoSwitchOffline: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded border-[#262936] bg-[#0D0E12] accent-[#7C3AED]"
              />
              <span>
                <span className="block text-xs font-medium text-[#F1F3F9]">
                  Auto-follow raids &amp; switch when offline
                </span>
                <span className="block text-xs text-[#9CA3AF]">
                  Joins outgoing raids automatically or switches when a stream ends
                </span>
              </span>
            </label>

            {config.autoSwitchOffline && (
              <div className="pl-7">
                <label htmlFor="fallback-channels" className="mb-1 block text-[11px] font-medium text-[#9CA3AF]">
                  Fallback channels (comma-separated, or leave blank for live Followed channel)
                </label>
                <input
                  id="fallback-channels"
                  type="text"
                  value={config.fallbackChannels}
                  onChange={(e) =>
                    onChange({ ...config, fallbackChannels: e.target.value })
                  }
                  placeholder="e.g. shroud, summit1g, lirik"
                  className="w-full rounded-md border border-[#262936] bg-[#0D0E12] px-3 py-1.5 font-mono text-xs text-[#F1F3F9] placeholder-[#6B7280] focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
            )}
          </div>

          <label className="flex cursor-pointer items-start gap-3 text-sm text-[#D1D5DB]">
            <input
              type="checkbox"
              checked={config.resetAtMidnight}
              onChange={(e) =>
                onChange({ ...config, resetAtMidnight: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-[#262936] bg-[#0D0E12] accent-[#7C3AED]"
            />
            <span>
              <span className="block text-xs font-medium text-[#F1F3F9]">
                Reset chest count at midnight
              </span>
              <span className="block text-xs text-[#9CA3AF]">
                Automatically resets chests claimed and estimated points to 0 at the start of each new day while keeping the 15-minute cooldown timer
              </span>
            </span>
          </label>
        </div>
      </div>

      {/* Target Selectors */}
      <div className="border-b border-[#262936] px-5 py-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[#F1F3F9]">
            Target Bonus Button Selectors
          </h3>
          <span className="font-mono text-xs tabular-nums text-[#9CA3AF]">
            {config.customSelectors.length} active
          </span>
        </div>

        <div className="divide-y divide-[#262936] rounded-md border border-[#262936] bg-[#0D0E12]">
          {config.customSelectors.map((sel) => (
            <div
              key={sel}
              className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
            >
              <code className="truncate font-mono text-[#D1D5DB]" title={sel}>
                {sel}
              </code>
              <button
                type="button"
                onClick={() => handleRemoveSelector(sel)}
                disabled={config.customSelectors.length <= 1}
                aria-label={`Remove selector ${sel}`}
                className="rounded p-1 text-[#9CA3AF] transition-colors hover:bg-[#1C1F28] hover:text-[#EF4444] disabled:opacity-30 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddSelector} className="mt-3 flex gap-2">
          <input
            type="text"
            value={newSelector}
            onChange={(e) => setNewSelector(e.target.value)}
            placeholder="Add CSS selector (e.g. button.claim-bonus)"
            aria-label="Add custom CSS selector"
            className="min-w-0 flex-1 rounded-md border border-[#262936] bg-[#0D0E12] px-3 py-2 font-mono text-xs text-[#F1F3F9] placeholder-[#6B7280] focus:border-[#7C3AED] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#262936] bg-[#1C1F28] px-3 py-2 text-xs font-medium text-[#F1F3F9] transition-colors hover:bg-[#232734] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </form>
      </div>

      {/* Export Studio */}
      <div className="px-5 py-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Export target format"
            className="inline-flex rounded-md border border-[#262936] bg-[#0D0E12] p-1"
          >
            {(
              [
                { id: 'extension', label: 'Chrome Extension' },
                { id: 'userscript', label: 'Tampermonkey' },
                { id: 'bookmarklet', label: 'Bookmarklet / Console' },
              ] as const
            ).map((tab) => {
              const active = exportTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setExportTab(tab.id)}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#1C1F28] text-[#F1F3F9]'
                      : 'text-[#9CA3AF] hover:text-[#F1F3F9]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#262936] bg-[#1C1F28] px-3 py-1.5 text-xs font-medium text-[#F1F3F9] transition-colors hover:bg-[#232734] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{exportTab === 'bookmarklet' ? 'Copy Bookmarklet' : 'Copy Code'}</span>
                </>
              )}
            </button>

            {exportTab === 'extension' && (
              <button
                type="button"
                onClick={onDownloadExtension}
                disabled={isPackaging}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#7C3AED] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isPackaging ? 'Building ZIP...' : 'Download .zip'}</span>
              </button>
            )}

            {exportTab === 'userscript' && (
              <button
                type="button"
                onClick={handleDownloadUserscript}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#7C3AED] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#6D28D9] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download .user.js</span>
              </button>
            )}
          </div>
        </div>

        {exportTab === 'bookmarklet' && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#262936] bg-[#0D0E12] px-3.5 py-2.5 text-xs">
            <span className="text-[#9CA3AF]">
              Drag this button to your bookmarks bar, then click it while watching a Twitch stream:
            </span>
            <a
              href={bookmarkletHref}
              onClick={(e) => e.preventDefault()}
              draggable
              className="inline-flex items-center rounded bg-[#7C3AED] px-3 py-1 font-semibold text-white whitespace-nowrap shrink-0"
              title="Drag me to your browser bookmarks bar"
            >
              ChestClaim Auto
            </a>
          </div>
        )}

        <pre className="thin-scrollbar max-h-64 overflow-auto rounded-md border border-[#262936] bg-[#0D0E12] p-3.5 font-mono text-[11.5px] leading-relaxed text-[#CBD5E1]">
          <code>{codePreview}</code>
        </pre>
      </div>
    </section>
  );
}
