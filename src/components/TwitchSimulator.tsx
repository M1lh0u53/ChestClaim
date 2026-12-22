import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Gift,
  Pause,
  Play,
  PlusCircle,
  RefreshCw,
  Send,
  Trash2,
  Zap,
} from 'lucide-react';
import { ClaimEvent, ClickerConfig, SUB_BONUS_POINTS, SubTier } from '../types/clicker';

interface TwitchSimulatorProps {
  config: ClickerConfig;
}

interface ChatMessage {
  id: string;
  user: string;
  color: string;
  text: string;
}

const INITIAL_CHAT: ChatMessage[] = [
  { id: 'm1', user: 'Kestrel_OW', color: '#38BDF8', text: 'that citadel lighting looks unreal' },
  { id: 'm2', user: 'Vespera', color: '#A78BFA', text: 'waiting for the boss gate to open' },
  { id: 'm3', user: 'MakoByte', color: '#34D399', text: 'just hit 10k channel points in here' },
  { id: 'm4', user: 'riley_gg', color: '#FBBF24', text: 'grabbing my bonus chest before the raid' },
];

const EXTRA_CHAT_LINES: Omit<ChatMessage, 'id'>[] = [
  { user: 'SoraLive', color: '#F472B6', text: 'clean dodge on the bridge!' },
  { user: 'Nox_Tact', color: '#60A5FA', text: 'chat is farming points tonight' },
  { user: 'Hana_99', color: '#34D399', text: 'remember to hydrate everyone' },
  { user: 'CaliberX', color: '#FBBF24', text: 'that lantern reflection though' },
  { user: 'Aetheris', color: '#A78BFA', text: 'how long is tonight stream going?' },
];

const SIMULATED_CHANNELS = [
  { id: 'NorthernCitadel', game: 'Elderspire Chronicles', viewers: '4,812', initialPoints: 1250 },
  { id: 'VesperaLive', game: 'Apex Arena', viewers: '2,190', initialPoints: 840 },
  { id: 'MakoSpeedruns', game: 'Chrono Drift', viewers: '965', initialPoints: 3100 },
] as const;

export function TwitchSimulator({ config }: TwitchSimulatorProps) {
  const [activeChannel, setActiveChannel] = useState<string>(SIMULATED_CHANNELS[0].id);
  const [autoClickerEnabled, setAutoClickerEnabled] = useState(true);
  const [autoSpawnEnabled, setAutoSpawnEnabled] = useState(false);
  const [chestVisible, setChestVisible] = useState(false);
  const [channelBalances, setChannelBalances] = useState<Record<string, number>>({
    NorthernCitadel: 1250,
    VesperaLive: 840,
    MakoSpeedruns: 3100,
  });
  const [channelChests, setChannelChests] = useState<Record<string, number>>({
    NorthernCitadel: 0,
    VesperaLive: 0,
    MakoSpeedruns: 0,
  });
  const [channelTotalChests, setChannelTotalChests] = useState<Record<string, number>>({
    NorthernCitadel: 0,
    VesperaLive: 0,
    MakoSpeedruns: 0,
  });
  const [channelLastClaim, setChannelLastClaim] = useState<Record<string, number>>({});
  const [channelSubs, setChannelSubs] = useState<Record<string, Exclude<SubTier, 'auto'>>>({
    NorthernCitadel: 'tier1',
    VesperaLive: 'none',
    MakoSpeedruns: 'tier2',
  });
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_CHAT);
  const [chatInput, setChatInput] = useState('');
  const [claimLog, setClaimLog] = useState<ClaimEvent[]>([]);
  const [floatingPlus, setFloatingPlus] = useState<number | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [pendingInfo, setPendingInfo] = useState<string | null>(null);
  const [playerErrorVisible, setPlayerErrorVisible] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [raidTarget, setRaidTarget] = useState<string | null>(null);
  const [channelGames, setChannelGames] = useState<Record<string, string>>({
    NorthernCitadel: 'Elderspire Chronicles',
    VesperaLive: 'Apex Arena',
    MakoSpeedruns: 'Chrono Drift',
  });

  const currentMeta =
    SIMULATED_CHANNELS.find((c) => c.id === activeChannel) || SIMULATED_CHANNELS[0];
  const activeGame = channelGames[activeChannel] || currentMeta.game;
  const channelPoints = channelBalances[activeChannel] ?? 0;
  const activeChannelChests = channelChests[activeChannel] ?? 0;
  const activeChannelTotalChests = channelTotalChests[activeChannel] ?? 0;
  const activeLastClaim = channelLastClaim[activeChannel] ?? 0;
  const activeSubTier = channelSubs[activeChannel] ?? 'none';
  const activeBonusPoints = SUB_BONUS_POINTS[activeSubTier];

  const formatNextClaim = (): string => {
    if (!activeLastClaim) return 'Next est. claim: waiting for 1st chest';
    const cooldownMs = 15 * 60 * 1000;
    const remaining = cooldownMs - Math.max(0, nowTick - activeLastClaim);
    if (remaining <= 0) return 'Next est. claim: due anytime';
    const totalSec = Math.ceil(remaining / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `Next est. claim: ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const chatFooterRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const configRef = useRef(config);
  const enabledRef = useRef(autoClickerEnabled);
  const claimTimerRef = useRef<number | null>(null);
  const lastTriggerRef = useRef<'MutationObserver' | 'Fallback Scan' | 'Manual Click'>('Manual Click');
  const pendingDelayRef = useRef<number>(0);
  const matchedSelectorRef = useRef<string>('button[aria-label="Claim Bonus"]');

  configRef.current = config;
  enabledRef.current = autoClickerEnabled;

  const playChime = useCallback(() => {
    if (!configRef.current.playSoundCue) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
    } catch {
      // Ignore audio errors when autoplay policy restricts context
    }
  }, []);

  // Gentle simulated chat trickle
  useEffect(() => {
    let idx = 0;
    const interval = window.setInterval(() => {
      const next = EXTRA_CHAT_LINES[idx % EXTRA_CHAT_LINES.length];
      idx += 1;
      setMessages((prev) => [
        ...prev.slice(-14),
        { ...next, id: `msg-${Date.now()}-${idx}` },
      ]);
    }, 3400);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages]);

  // 1-second timer tick for live next-claim countdown
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Optional auto-spawn loop for hands-free testing
  useEffect(() => {
    if (!autoSpawnEnabled) return;
    const interval = window.setInterval(() => {
      setChestVisible((prev) => (prev ? prev : true));
    }, 4200);
    return () => window.clearInterval(interval);
  }, [autoSpawnEnabled]);

  // Simulated stream error #2000 auto-recovery
  useEffect(() => {
    if (!playerErrorVisible || !autoClickerEnabled || !config.autoRecoverErrors) return;
    setRecoveryNotice('Error #2000 detected · Clicking Reload Player in 1.5s...');
    const timer = window.setTimeout(() => {
      setPlayerErrorVisible(false);
      setRecoveryNotice('Stream player recovered from Error #2000');
      window.setTimeout(() => setRecoveryNotice(null), 3200);
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [playerErrorVisible, autoClickerEnabled, config.autoRecoverErrors]);

  // Simulated raid auto-follow
  useEffect(() => {
    if (!raidTarget || !autoClickerEnabled || !config.autoSwitchOffline) return;
    setRecoveryNotice(`Raid to #${raidTarget} detected · Joining raid in 2.2s...`);
    const timer = window.setTimeout(() => {
      const target = raidTarget;
      setRaidTarget(null);
      setChestVisible(false);
      setActiveChannel(target);
      setRecoveryNotice(`Joined raid to #${target}`);
      window.setTimeout(() => setRecoveryNotice(null), 3200);
    }, 2200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [raidTarget, autoClickerEnabled, config.autoSwitchOffline]);

  // Real MutationObserver + fallback interval running on the simulated chat footer DOM
  useEffect(() => {
    const root = chatFooterRef.current;
    if (!root) return;

    const findMatchingButton = (): { btn: HTMLButtonElement; selector: string } | null => {
      for (const selector of configRef.current.customSelectors) {
        try {
          const match = root.querySelector(selector);
          if (!match) continue;
          const btn = (match.tagName === 'BUTTON' ? match : match.closest('button')) as HTMLButtonElement | null;
          if (btn && !btn.disabled) {
            return { btn, selector };
          }
        } catch {
          // Ignore invalid user-entered CSS selector
        }
      }
      return null;
    };

    const scan = (source: 'MutationObserver' | 'Fallback Scan') => {
      if (!enabledRef.current) return;
      if (configRef.current.onlyWhenTabVisible && document.visibilityState !== 'visible') return;

      const found = findMatchingButton();
      if (!found || found.btn.dataset.chestclaimQueued === '1') return;

      found.btn.dataset.chestclaimQueued = '1';
      const minD = configRef.current.minDelayMs;
      const maxD = Math.max(minD, configRef.current.maxDelayMs);
      const delay = minD + Math.floor(Math.random() * (maxD - minD + 1));

      setPendingInfo(`Detected via ${source} · Clicking in ${delay} ms`);

      claimTimerRef.current = window.setTimeout(() => {
        if (!enabledRef.current || !found.btn.isConnected) {
          delete found.btn.dataset.chestclaimQueued;
          setPendingInfo(null);
          return;
        }
        lastTriggerRef.current = source;
        pendingDelayRef.current = delay;
        matchedSelectorRef.current = found.selector;
        found.btn.click();
        setPendingInfo(null);
      }, delay);
    };

    const observer = new MutationObserver(() => {
      scan('MutationObserver');
    });

    observer.observe(root, { childList: true, subtree: true });

    const fallbackId = window.setInterval(() => {
      scan('Fallback Scan');
    }, config.pollIntervalMs);

    // Run once immediately in case chest is already visible when toggled on
    if (autoClickerEnabled) {
      scan('Fallback Scan');
    }

    return () => {
      observer.disconnect();
      window.clearInterval(fallbackId);
      if (claimTimerRef.current) {
        window.clearTimeout(claimTimerRef.current);
        claimTimerRef.current = null;
      }
      setPendingInfo(null);
    };
  }, [autoClickerEnabled, config.pollIntervalMs, config.customSelectors]);

  const handleChestClick = () => {
    if (!chestVisible) return;
    const trigger = lastTriggerRef.current;
    const delayMs = trigger === 'Manual Click' ? 0 : pendingDelayRef.current;
    const selectorMatched =
      trigger === 'Manual Click' ? 'User click' : matchedSelectorRef.current;

    lastTriggerRef.current = 'Manual Click';
    pendingDelayRef.current = 0;

    const bonusPts = SUB_BONUS_POINTS[channelSubs[activeChannel] ?? 'none'];

    setChestVisible(false);
    setChannelBalances((prev) => ({
      ...prev,
      [activeChannel]: (prev[activeChannel] ?? 0) + bonusPts,
    }));
    setChannelChests((prev) => ({
      ...prev,
      [activeChannel]: (prev[activeChannel] ?? 0) + 1,
    }));
    setChannelTotalChests((prev) => ({
      ...prev,
      [activeChannel]: (prev[activeChannel] ?? 0) + 1,
    }));
    const claimTs = Date.now();
    setChannelLastClaim((prev) => ({
      ...prev,
      [activeChannel]: claimTs,
    }));
    setNowTick(claimTs);
    setFloatingPlus(bonusPts);
    playChime();
    window.setTimeout(() => setFloatingPlus(null), 950);

    const now = new Date();
    const timestamp = now.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    setClaimLog((prev) => [
      {
        id: `claim-${Date.now()}`,
        timestamp,
        channel: `#${activeChannel}`,
        trigger,
        delayMs,
        pointsAdded: bonusPts,
        selectorMatched,
      },
      ...prev.slice(0, 19),
    ]);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    setMessages((prev) => [
      ...prev.slice(-14),
      { id: `you-${Date.now()}`, user: 'You', color: '#A78BFA', text: trimmed },
    ]);
    setChatInput('');
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Simulator Panel */}
      <section
        aria-label="Live Twitch Bonus Chest Simulator"
        className="overflow-hidden rounded-lg border border-[#262936] bg-[#15171E]"
      >
        {/* Simulator Controls Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#262936] px-5 py-3.5">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F9]">
              Live Twitch Bonus Chest Simulator
            </h2>
            <p className="mt-0.5 text-xs text-[#9CA3AF]">
              Runs your exact MutationObserver logic against a live simulated chat footer
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoClickerEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                autoClickerEnabled
                  ? 'border-[#16A34A]/50 bg-[#16A34A]/15 text-[#4ADE80] hover:bg-[#16A34A]/25'
                  : 'border-[#262936] bg-[#1C1F28] text-[#D1D5DB] hover:bg-[#232734]'
              }`}
            >
              {autoClickerEnabled ? (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Auto-Clicker Active</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Auto-Clicker Paused</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setAutoSpawnEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                autoSpawnEnabled
                  ? 'border-[#7C3AED] bg-[#7C3AED]/20 text-[#DDD6FE]'
                  : 'border-[#262936] bg-[#1C1F28] text-[#D1D5DB] hover:bg-[#232734]'
              }`}
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{autoSpawnEnabled ? 'Auto-Spawn: On' : 'Auto-Spawn: Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setRecoveryNotice(null);
                setPlayerErrorVisible(true);
              }}
              disabled={playerErrorVisible}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#262936] bg-[#1C1F28] px-3 py-1.5 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-[#232734] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-[#FBBF24]" aria-hidden="true" />
              <span>Test #2000 Error</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const idx = SIMULATED_CHANNELS.findIndex((c) => c.id === activeChannel);
                const next = SIMULATED_CHANNELS[(idx + 1) % SIMULATED_CHANNELS.length].id;
                setRecoveryNotice(null);
                setRaidTarget(next);
              }}
              disabled={Boolean(raidTarget)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#262936] bg-[#1C1F28] px-3 py-1.5 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-[#232734] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 text-[#A78BFA]" aria-hidden="true" />
              <span>Test Raid</span>
            </button>

            <button
              type="button"
              onClick={() => setChestVisible(true)}
              disabled={chestVisible}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#7C3AED] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Spawn Bonus Chest</span>
            </button>
          </div>
        </div>

        {/* Simulated Twitch Stream + Chat Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Stream Video Frame */}
          <div className="flex flex-col border-b border-[#262936] bg-[#0D0E12] lg:col-span-7 lg:border-b-0 lg:border-r">
            <div data-a-target="video-player" className="relative aspect-video w-full overflow-hidden bg-[#11131A]">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/stream_stage_backdrop_1796611317283.jpg"
                  alt="Simulated gaming stream stage showing a mountain citadel at night"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#131726] via-[#1B1F33] to-[#0D0E12] p-6 text-center">
                  <span className="font-display text-sm font-medium text-[#9CA3AF]">
                    Simulated Stream Stage — #NorthernCitadel
                  </span>
                </div>
              )}
              {playerErrorVisible && (
                <div
                  data-a-target="player-overlay-content-gate"
                  className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/85 p-6 text-center"
                >
                  <AlertTriangle className="mb-2 h-7 w-7 text-[#FBBF24]" aria-hidden="true" />
                  <p className="font-display text-sm font-semibold text-[#F1F3F9]">
                    There was a network error. Please try again. (Error #2000)
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPlayerErrorVisible(false);
                      setRecoveryNotice('Stream player manually reloaded');
                      window.setTimeout(() => setRecoveryNotice(null), 2600);
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded bg-[#7C3AED] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#6D28D9] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Click Here to Reload Player</span>
                  </button>
                </div>
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
              <div className="absolute bottom-3 left-3 flex items-center gap-2 text-xs text-[#F1F3F9]">
                <span className="rounded bg-[#DC2626] px-1.5 py-0.5 font-display text-[11px] font-bold tracking-wide text-white">
                  LIVE
                </span>
                <span className="font-medium">{currentMeta.id}</span>
                <span aria-hidden="true" className="text-[#9CA3AF]">
                  ·
                </span>
                <span className="font-mono tabular-nums text-[#D1D5DB]">{currentMeta.viewers} viewers</span>
              </div>
            </div>

            {/* Stream Info & Reaction Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#9CA3AF]">
                <select
                  aria-label="Simulated stream game category"
                  value={activeGame}
                  onChange={(e) => {
                    const nextGame = e.target.value;
                    setChannelGames((prev) => ({ ...prev, [activeChannel]: nextGame }));
                  }}
                  className="rounded border border-[#262936] bg-[#15171E] px-2 py-0.5 font-medium text-[#F1F3F9] focus:border-[#7C3AED] focus:outline-none cursor-pointer"
                >
                  <option value="Elderspire Chronicles">Elderspire Chronicles</option>
                  <option value="Apex Arena">Apex Arena</option>
                  <option value="Chrono Drift">Chrono Drift</option>
                  <option value="Just Chatting">Just Chatting</option>
                  <option value="Valorant">Valorant</option>
                </select>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#D1D5DB]">
                  {activeChannelChests} today
                </span>
                <span className="font-mono tabular-nums text-[#9CA3AF]">
                  ({activeChannelTotalChests} total)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (!config.resetAtMidnight) {
                      setRecoveryNotice('Enable "Reset chest count at midnight" to test');
                      window.setTimeout(() => setRecoveryNotice(null), 2800);
                      return;
                    }
                    setChannelChests((prev) => {
                      const next: Record<string, number> = {};
                      for (const key of Object.keys(prev)) next[key] = 0;
                      return next;
                    });
                    setRecoveryNotice('New day (00:00) · Chest counts reset');
                    window.setTimeout(() => setRecoveryNotice(null), 3000);
                  }}
                  className="rounded border border-[#262936] bg-[#1C1F28] px-2 py-0.5 text-[11px] font-medium text-[#F1F3F9] transition-colors hover:border-[#7C3AED] hover:bg-[#232635] cursor-pointer"
                >
                  Test Midnight Reset
                </button>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#A78BFA]">
                  {formatNextClaim()}
                </span>
              </div>
              <div className="font-mono text-xs tabular-nums text-[#D1D5DB]">
                {recoveryNotice ? (
                  <span className="text-[#FBBF24]">{recoveryNotice}</span>
                ) : pendingInfo ? (
                  <span className="text-[#4ADE80]">{pendingInfo}</span>
                ) : (
                  <span className="text-[#9CA3AF]">
                    {chestVisible
                      ? 'Bonus chest waiting in chat footer'
                      : 'Watching chat footer DOM'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Simulated Twitch Chat Column */}
          <div className="flex h-[380px] flex-col bg-[#12141B] lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262936] px-3.5 py-2">
              <span className="font-display text-xs font-semibold text-[#F1F3F9]">
                Stream Chat
              </span>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Simulated Twitch channel"
                  value={activeChannel}
                  onChange={(e) => {
                    setActiveChannel(e.target.value);
                    setChestVisible(false);
                  }}
                  className="rounded border border-[#262936] bg-[#0D0E12] px-2 py-1 font-mono text-[11px] text-[#D1D5DB] focus:border-[#7C3AED] focus:outline-none"
                >
                  {SIMULATED_CHANNELS.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      #{ch.id} ({channelChests[ch.id] ?? 0})
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Simulated subscription tier"
                  value={activeSubTier}
                  onChange={(e) =>
                    setChannelSubs((prev) => ({
                      ...prev,
                      [activeChannel]: e.target.value as Exclude<SubTier, 'auto'>,
                    }))
                  }
                  className="rounded border border-[#262936] bg-[#0D0E12] px-2 py-1 font-mono text-[11px] text-[#A78BFA] focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="none">No Sub (+50)</option>
                  <option value="tier1">Tier 1 (+60)</option>
                  <option value="tier2">Tier 2 (+70)</option>
                  <option value="tier3">Tier 3 (+100)</option>
                </select>
              </div>
            </div>

            {raidTarget && (
              <div
                data-test-selector="raid-banner"
                className="flex items-center justify-between gap-2 border-b border-[#7C3AED]/40 bg-[#7C3AED]/15 px-3.5 py-2 text-xs"
              >
                <span className="text-[#EDE9FE]">
                  #{activeChannel} is raiding <strong className="font-semibold">#{raidTarget}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const target = raidTarget;
                    setRaidTarget(null);
                    setChestVisible(false);
                    setActiveChannel(target);
                    setRecoveryNotice(`Joined raid to #${target}`);
                    window.setTimeout(() => setRecoveryNotice(null), 2600);
                  }}
                  className="rounded bg-[#7C3AED] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#6D28D9] cursor-pointer"
                >
                  Join
                </button>
              </div>
            )}

            {/* Chat Feed */}
            <div
              ref={chatScrollRef}
              className="thin-scrollbar flex-1 space-y-2 overflow-y-auto px-3.5 py-3 text-xs"
            >
              {messages.map((m) => (
                <div key={m.id} className="leading-relaxed">
                  <span className="font-semibold" style={{ color: m.color }}>
                    {m.user}
                  </span>
                  <span className="text-[#9CA3AF]">: </span>
                  <span className="text-[#E5E7EB]">{m.text}</span>
                </div>
              ))}
            </div>

            {/* Chat Input + Channel Points Bonus Footer */}
            <div className="border-t border-[#262936] bg-[#15171E] p-3">
              <form onSubmit={handleSendChat} className="flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Send a message"
                  aria-label="Simulated chat message"
                  className="min-w-0 flex-1 rounded border border-[#262936] bg-[#0D0E12] px-2.5 py-1.5 text-xs text-[#F1F3F9] placeholder-[#6B7280] focus:border-[#7C3AED] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send simulated chat message"
                  className="inline-flex items-center justify-center rounded bg-[#262936] px-2.5 py-1.5 text-[#D1D5DB] transition-colors hover:bg-[#323648] hover:text-white cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </form>

              {/* Simulated Twitch Community Points Summary Container */}
              <div
                ref={chatFooterRef}
                data-test-selector="community-points-summary"
                className="community-points-summary mt-2.5 flex min-h-[36px] items-center justify-between gap-2"
              >
                <div className="relative flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#7C3AED]/20 text-[11px] font-bold text-[#A78BFA]"
                  >
                    P
                  </span>
                  <span
                    data-test-selector="copo-balance-string"
                    className="font-mono text-xs font-semibold tabular-nums text-[#F1F3F9]"
                  >
                    {channelPoints.toLocaleString()}
                  </span>
                  {floatingPlus !== null && (
                    <span className="font-mono text-xs font-bold text-[#4ADE80] transition-transform duration-300">
                      +{floatingPlus}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {chestVisible ? (
                    <button
                      type="button"
                      aria-label="Claim Bonus"
                      onClick={handleChestClick}
                      className="claimable-bonus__icon inline-flex items-center gap-1.5 rounded bg-[#00A859] px-2.5 py-1.5 text-xs font-bold text-white transition-transform duration-150 hover:bg-[#00C066] active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ADE80]"
                    >
                      <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>+{activeBonusPoints}</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-[#6B7280]">
                      Next bonus chest idle
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Claim Ledger Table */}
      <section
        aria-label="Simulated Claim Ledger"
        className="rounded-lg border border-[#262936] bg-[#15171E]"
      >
        <div className="flex items-center justify-between border-b border-[#262936] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <h3 className="font-display text-sm font-semibold text-[#F1F3F9]">
              Session Claim Ledger
            </h3>
            <span className="font-mono text-xs tabular-nums text-[#9CA3AF]">
              {claimLog.length} {claimLog.length === 1 ? 'claim' : 'claims'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setClaimLog([])}
            disabled={claimLog.length === 0}
            className="inline-flex items-center gap-1.5 rounded border border-[#262936] bg-[#1C1F28] px-2.5 py-1 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-[#232734] disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>

        {claimLog.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-5 py-8 text-center">
            <p className="text-sm font-medium text-[#D1D5DB]">
              No bonus chests claimed yet
            </p>
            <p className="mt-1 max-w-md text-xs text-[#9CA3AF]">
              Click “Spawn Bonus Chest” above to watch the MutationObserver detect the green chest button and click it automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#262936] text-[#9CA3AF]">
                  <th className="px-4 py-2.5 font-medium">Time</th>
                  <th className="px-4 py-2.5 font-medium">Channel</th>
                  <th className="px-4 py-2.5 font-medium">Detection</th>
                  <th className="px-4 py-2.5 text-right font-medium">Reaction</th>
                  <th className="px-4 py-2.5 text-right font-medium">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262936]">
                {claimLog.map((row) => (
                  <tr key={row.id} className="hover:bg-[#1C1F28]/60">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-[#D1D5DB]">
                      {row.timestamp}
                    </td>
                    <td className="px-4 py-2.5 text-[#F1F3F9]">{row.channel}</td>
                    <td className="px-4 py-2.5 text-[#D1D5DB]">{row.trigger}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#9CA3AF]">
                      {row.delayMs} ms
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#4ADE80]">
                      +{row.pointsAdded}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
