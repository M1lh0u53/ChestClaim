import { Download, FolderOpen, Terminal } from 'lucide-react';

interface InstallGuideProps {
  onDownloadExtension: () => void;
  isPackaging: boolean;
}

export function InstallGuide({
  onDownloadExtension,
  isPackaging,
}: InstallGuideProps) {
  return (
    <section
      aria-label="Installation and Setup Guide"
      className="rounded-lg border border-[#262936] bg-[#15171E]"
    >
      <div className="border-b border-[#262936] px-6 py-5">
        <h2 className="font-display text-lg font-semibold text-[#F1F3F9]">
          How to Run ChestClaim on Real Twitch Streams
        </h2>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#9CA3AF]">
          For browser security, websites cannot click buttons inside another open tab. Installing the generated Chrome Extension or Userscript runs the auto-clicker directly inside{' '}
          <span className="font-mono text-[#D1D5DB]">twitch.tv</span> with zero external network requests.
        </p>
      </div>

      <div className="grid grid-cols-1 divide-y divide-[#262936] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        {/* Method 1 */}
        <div className="flex flex-col justify-between p-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#A78BFA]">
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
              <span>Method 01 · Recommended</span>
            </div>
            <h3 className="mt-2 font-display text-base font-semibold text-[#F1F3F9]">
              Chrome, Edge, or Brave Extension
            </h3>
            <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-[#D1D5DB]">
              <li>
                <span className="font-mono text-xs text-[#9CA3AF]">1. </span>
                Right-click the downloaded <code className="rounded bg-[#0D0E12] px-1.5 py-0.5 font-mono text-xs">.zip</code> and click Extract All.
              </li>
              <li>
                <span className="font-mono text-xs text-[#9CA3AF]">2. </span>
                Open <code className="rounded bg-[#0D0E12] px-1.5 py-0.5 font-mono text-xs">chrome://extensions</code> and enable Developer mode.
              </li>
              <li>
                <span className="font-mono text-xs text-[#9CA3AF]">3. </span>
                Click Load unpacked and select the exact folder that directly contains <code className="rounded bg-[#0D0E12] px-1.5 py-0.5 font-mono text-xs">manifest.json</code> (if Windows created a subfolder inside yours, open that inner folder).
              </li>
            </ol>
          </div>

          <button
            type="button"
            onClick={onDownloadExtension}
            disabled={isPackaging}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isPackaging ? 'Packaging ZIP...' : 'Download Extension (.zip)'}</span>
          </button>
        </div>

        {/* Method 2 */}
        <div className="flex flex-col justify-between p-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#9CA3AF]">
              <Terminal className="h-4 w-4" aria-hidden="true" />
              <span>Method 02 · Userscript Manager</span>
            </div>
            <h3 className="mt-2 font-display text-base font-semibold text-[#F1F3F9]">
              Tampermonkey or Violentmonkey
            </h3>
            <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-[#D1D5DB]">
              <li>
                <span className="font-mono text-xs text-[#9CA3AF]">1. </span>
                Install Tampermonkey or Violentmonkey in Chrome or Firefox.
              </li>
              <li>
                <span className="font-mono text-xs text-[#9CA3AF]">2. </span>
                Switch to the Tampermonkey tab in the Builder and download <code className="rounded bg-[#0D0E12] px-1.5 py-0.5 font-mono text-xs">.user.js</code>.
              </li>
              <li>
                <span className="font-mono text-xs text-[#9CA3AF]">3. </span>
                Open the file or paste it into a new Userscript and save.
              </li>
            </ol>
          </div>
          <p className="mt-6 text-xs text-[#9CA3AF]">
            Works automatically on Firefox, Safari Userscripts, and Chromium browsers.
          </p>
        </div>

        {/* Method 3 */}
        <div className="flex flex-col justify-between p-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#9CA3AF]">
              <Terminal className="h-4 w-4" aria-hidden="true" />
              <span>Method 03 · Zero Install</span>
            </div>
            <h3 className="mt-2 font-display text-base font-semibold text-[#F1F3F9]">
              Bookmarklet or DevTools Console
            </h3>
            <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-[#D1D5DB]">
              <li>
                <span className="font-mono text-xs text-[#9CA3AF]">1. </span>
                Open the Bookmarklet / Console tab in the Builder.
              </li>
              <li>
                <span className="font-mono text-xs text-[#9CA3AF]">2. </span>
                Drag the ChestClaim Auto link onto your browser bookmarks bar.
              </li>
              <li>
                <span className="font-mono text-xs text-[#9CA3AF]">3. </span>
                Click the bookmark once whenever you open a Twitch stream tab.
              </li>
            </ol>
          </div>
          <p className="mt-6 text-xs text-[#9CA3AF]">
            Stays active for the current tab session until you close or refresh the page.
          </p>
        </div>
      </div>
    </section>
  );
}
