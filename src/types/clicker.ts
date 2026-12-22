export interface ClickerConfig {
  minDelayMs: number;
  maxDelayMs: number;
  pollIntervalMs: number;
  onlyWhenTabVisible: boolean;
  showOnPageBadge: boolean;
  playSoundCue: boolean;
  autoRecoverErrors: boolean;
  autoSwitchOffline: boolean;
  fallbackChannels: string;
  resetAtMidnight: boolean;
  customSelectors: string[];
}

export const DEFAULT_SELECTORS: string[] = [
  'button[aria-label="Claim Bonus"]',
  'button[aria-label*="Claim Bonus" i]',
  '.claimable-bonus__icon',
  '[data-test-selector="community-points-summary"] button[class*="claimable"]',
];

export const DEFAULT_CONFIG: ClickerConfig = {
  minDelayMs: 450,
  maxDelayMs: 1400,
  pollIntervalMs: 2500,
  onlyWhenTabVisible: false,
  showOnPageBadge: true,
  playSoundCue: false,
  autoRecoverErrors: true,
  autoSwitchOffline: true,
  fallbackChannels: '',
  resetAtMidnight: true,
  customSelectors: [...DEFAULT_SELECTORS],
};

export interface ClaimEvent {
  id: string;
  timestamp: string;
  channel: string;
  trigger: 'MutationObserver' | 'Fallback Scan' | 'Manual Click';
  delayMs: number;
  pointsAdded: number;
  selectorMatched: string;
}

export type SubTier = 'auto' | 'none' | 'tier1' | 'tier2' | 'tier3';

export const SUB_BONUS_POINTS: Record<Exclude<SubTier, 'auto'>, number> = {
  none: 50,
  tier1: 60,
  tier2: 70,
  tier3: 100,
};

export type ExportFormat = 'extension' | 'userscript' | 'bookmarklet';
export type StudioView = 'builder' | 'simulator' | 'guide';
