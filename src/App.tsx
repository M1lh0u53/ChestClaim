import { useEffect, useState } from 'react';
import { TopBar } from './components/TopBar';
import { ConfiguratorPanel } from './components/ConfiguratorPanel';
import { TwitchSimulator } from './components/TwitchSimulator';
import { InstallGuide } from './components/InstallGuide';
import { buildExtensionZip } from './lib/generators';
import { ClickerConfig, DEFAULT_CONFIG, StudioView } from './types/clicker';

const STORAGE_KEY = 'chestclaim_config_v1';

function loadInitialConfig(): ClickerConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ClickerConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      customSelectors:
        Array.isArray(parsed.customSelectors) && parsed.customSelectors.length > 0
          ? parsed.customSelectors
          : DEFAULT_CONFIG.customSelectors,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export default function App() {
  const [config, setConfig] = useState<ClickerConfig>(loadInitialConfig);
  const [activeView, setActiveView] = useState<StudioView>('builder');
  const [isPackaging, setIsPackaging] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  const handleDownloadExtension = async () => {
    setIsPackaging(true);
    setDownloadError(null);
    try {
      const zipBlob = await buildExtensionZip(config);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'chestclaim-twitch-extension.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      setDownloadError(
        'Could not package extension ZIP in this browser context. Use the Tampermonkey tab instead.'
      );
    } finally {
      setIsPackaging(false);
    }
  };

  return (
    <div id="top" className="min-h-screen bg-[#0D0E12] text-[#F1F3F9] flex flex-col">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        onDownloadExtension={handleDownloadExtension}
        isPackaging={isPackaging}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-8 sm:px-6 lg:px-8">
        {/* Clean Editorial Intro */}
        <div className="mb-8 max-w-3xl">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
            <span>Twitch Channel Points Automation</span>
            <span aria-hidden="true">·</span>
            <span>Manifest V3 Extension &amp; Userscript</span>
            <span aria-hidden="true">·</span>
            <span>Runs Locally on twitch.tv</span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F1F3F9] sm:text-3xl [text-wrap:balance]">
            Automatic bonus chest collector for Twitch streams
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#9CA3AF]">
            Configure reaction delay jitter, target selectors, and notification cues, test them live against our simulated Twitch chat footer, then export a ready-to-load Chrome extension or Tampermonkey script.
          </p>
          {downloadError && (
            <p role="alert" className="mt-3 text-xs font-medium text-[#F87171]">
              {downloadError}
            </p>
          )}
        </div>

        {/* Workspace Views */}
        {activeView === 'builder' && (
          <div className="space-y-8">
            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
              <div className="xl:col-span-5">
                <ConfiguratorPanel
                  config={config}
                  onChange={setConfig}
                  onDownloadExtension={handleDownloadExtension}
                  isPackaging={isPackaging}
                />
              </div>
              <div className="xl:col-span-7">
                <TwitchSimulator config={config} />
              </div>
            </div>

            <InstallGuide
              onDownloadExtension={handleDownloadExtension}
              isPackaging={isPackaging}
            />
          </div>
        )}

        {activeView === 'simulator' && (
          <div className="mx-auto max-w-5xl">
            <TwitchSimulator config={config} />
          </div>
        )}

        {activeView === 'guide' && (
          <div className="mx-auto max-w-5xl">
            <InstallGuide
              onDownloadExtension={handleDownloadExtension}
              isPackaging={isPackaging}
            />
          </div>
        )}
      </main>

      <footer className="border-t border-[#262936] py-5">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 text-xs text-[#9CA3AF] sm:px-6 lg:px-8">
          <span>ChestClaim · Local browser automation for Twitch Channel Points</span>
          <span>No Twitch credentials or external servers required</span>
        </div>
      </footer>
    </div>
  );
}
