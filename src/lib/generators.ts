import JSZip from 'jszip';
import { ClickerConfig } from '../types/clicker';

/**
 * Generates the core content script shared by the Chrome Extension and Tampermonkey Userscript.
 */
export function generateCoreScript(config: ClickerConfig, mode: 'extension' | 'userscript'): string {
  const selectorsJson = JSON.stringify(config.customSelectors, null, 2);
  const isExt = mode === 'extension';

  return `(() => {
  'use strict';

  const DEFAULT_CONFIG = {
    minDelayMs: ${config.minDelayMs},
    maxDelayMs: ${Math.max(config.minDelayMs, config.maxDelayMs)},
    pollIntervalMs: ${config.pollIntervalMs},
    onlyWhenTabVisible: ${config.onlyWhenTabVisible},
    showOnPageBadge: ${config.showOnPageBadge},
    playSoundCue: ${config.playSoundCue},
    autoRecoverErrors: ${config.autoRecoverErrors},
    autoSwitchOffline: ${config.autoSwitchOffline},
    fallbackChannels: ${JSON.stringify(config.fallbackChannels || '')},
    resetAtMidnight: ${config.resetAtMidnight},
    selectors: ${selectorsJson.replace(/\n/g, '\n    ')}
  };

  const INSTANCE_ID = String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8);
  if (document.documentElement) {
    document.documentElement.dataset.chestclaimInstance = INSTANCE_ID;
  }

  function isActiveInstance() {
    return !document.documentElement || document.documentElement.dataset.chestclaimInstance === INSTANCE_ID;
  }

  function isExtContextValid() {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id) && Boolean(chrome.storage && chrome.storage.local);
  }

  const SUB_BONUS_POINTS = {
    none: 50,
    tier1: 60,
    tier2: 70,
    tier3: 100
  };

  let CONFIG = { ...DEFAULT_CONFIG };
  let enabled = true;
  let channelStats = {};
  let channelSubs = {};
  let pollTimerId = null;
  let storageListener = null;
  let lastCheckedDayKey = '';
  let lastDayCheckAt = 0;

  function getLocalDayKey(ts) {
    const d = ts ? new Date(ts) : new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function applyMidnightResetToStats(rawStats, today, nowTs) {
    const src = (rawStats && typeof rawStats === 'object') ? rawStats : {};
    const next = {};
    let changed = false;
    let wipedCount = 0;
    for (const [ch, entry] of Object.entries(src)) {
      if (!entry || typeof entry !== 'object') continue;
      const effectiveDay = entry.dayKey || (entry.lastTime ? getLocalDayKey(Number(entry.lastTime)) : '');
      const hasProgress = Number(entry.count || 0) > 0 || Number(entry.points || 0) > 0;
      const totalCount = Math.max(Number(entry.totalCount !== undefined ? entry.totalCount : entry.count || 0), Number(entry.count || 0));
      const totalPoints = Math.max(Number(entry.totalPoints !== undefined ? entry.totalPoints : entry.points || 0), Number(entry.points || 0));
      if (effectiveDay && effectiveDay !== today) {
        if (hasProgress) wipedCount += 1;
        changed = true;
        next[ch] = {
          count: 0,
          points: 0,
          totalCount,
          totalPoints,
          lastTime: Number(entry.lastTime || 0),
          lastPoints: 0,
          detectedSub: entry.detectedSub || 'none',
          dayKey: today,
          midnightResetAt: nowTs
        };
      } else if (!entry.dayKey && entry.lastTime) {
        changed = true;
        next[ch] = { ...entry, totalCount, totalPoints, dayKey: today };
      } else if (entry.totalCount === undefined || entry.totalPoints === undefined) {
        changed = true;
        next[ch] = { ...entry, totalCount, totalPoints };
      } else {
        next[ch] = entry;
      }
    }
    return { stats: next, changed, wipedCount };
  }

  function getChannelName(pathname) {
    const raw = (pathname || location.pathname || '').split('/').filter(Boolean);
    const first = (raw[0] || '').toLowerCase();
    const second = (raw[1] || '').toLowerCase();
    const reserved = new Set([
      '',
      'directory',
      'downloads',
      'jobs',
      'settings',
      'subscriptions',
      'inventory',
      'drops',
      'wallet',
      'videos',
      'friends',
      'search'
    ]);
    if ((first === 'popout' || first === 'moderator' || first === 'embed') && second) {
      return second;
    }
    if (first && !reserved.has(first)) {
      return first;
    }
    return 'twitch';
  }

  function applySettings(next) {
    if (!next || typeof next !== 'object') return;
    const prevPoll = CONFIG.pollIntervalMs;
    const minD = typeof next.minDelayMs === 'number' ? Math.max(50, next.minDelayMs) : CONFIG.minDelayMs;
    const maxD = typeof next.maxDelayMs === 'number' ? Math.max(minD, next.maxDelayMs) : Math.max(minD, CONFIG.maxDelayMs);
    CONFIG = {
      ...CONFIG,
      minDelayMs: minD,
      maxDelayMs: maxD,
      pollIntervalMs: typeof next.pollIntervalMs === 'number' ? Math.max(500, next.pollIntervalMs) : CONFIG.pollIntervalMs,
      onlyWhenTabVisible: typeof next.onlyWhenTabVisible === 'boolean' ? next.onlyWhenTabVisible : CONFIG.onlyWhenTabVisible,
      showOnPageBadge: typeof next.showOnPageBadge === 'boolean' ? next.showOnPageBadge : CONFIG.showOnPageBadge,
      playSoundCue: typeof next.playSoundCue === 'boolean' ? next.playSoundCue : CONFIG.playSoundCue,
      autoRecoverErrors: typeof next.autoRecoverErrors === 'boolean' ? next.autoRecoverErrors : CONFIG.autoRecoverErrors,
      autoSwitchOffline: typeof next.autoSwitchOffline === 'boolean' ? next.autoSwitchOffline : CONFIG.autoSwitchOffline,
      fallbackChannels: typeof next.fallbackChannels === 'string' ? next.fallbackChannels : CONFIG.fallbackChannels,
      resetAtMidnight: typeof next.resetAtMidnight === 'boolean' ? next.resetAtMidnight : CONFIG.resetAtMidnight,
    };
    if (pollTimerId !== null && CONFIG.pollIntervalMs !== prevPoll) {
      startFallbackScanner();
    }
  }

  ${
    isExt
      ? `// Sync state, per-channel counters, sub tiers, and live settings with Chrome Extension popup
  if (isExtContextValid()) {
    chrome.storage.local.get(
      ['chestclaimEnabled', 'chestclaimChannelStats', 'chestclaimChannelSubs', 'chestclaimSettings'],
      (res) => {
        if (!isActiveInstance() || !res || (chrome.runtime && chrome.runtime.lastError)) return;
        if (typeof res.chestclaimEnabled === 'boolean') enabled = res.chestclaimEnabled;
        if (res.chestclaimChannelStats && typeof res.chestclaimChannelStats === 'object') {
          channelStats = res.chestclaimChannelStats;
        }
        if (res.chestclaimChannelSubs && typeof res.chestclaimChannelSubs === 'object') {
          channelSubs = res.chestclaimChannelSubs;
        }
        if (res.chestclaimSettings) applySettings(res.chestclaimSettings);
      }
    );

    storageListener = (changes) => {
      if (!isActiveInstance() || !isExtContextValid()) {
        cleanupOrphaned();
        return;
      }
      if (changes.chestclaimEnabled) enabled = Boolean(changes.chestclaimEnabled.newValue);
      if (changes.chestclaimChannelStats) {
        channelStats = changes.chestclaimChannelStats.newValue || {};
      }
      if (changes.chestclaimChannelSubs) {
        channelSubs = changes.chestclaimChannelSubs.newValue || {};
      }
      if (changes.chestclaimSettings) applySettings(changes.chestclaimSettings.newValue);
    };
    chrome.storage.onChanged.addListener(storageListener);
  }`
      : `// Persist per-channel counts and sub preferences in Userscript / localStorage
  try {
    const saved = JSON.parse(localStorage.getItem('chestclaim_channel_stats') || '{}');
    if (saved && typeof saved === 'object') channelStats = saved;
    const savedSubs = JSON.parse(localStorage.getItem('chestclaim_channel_subs') || '{}');
    if (savedSubs && typeof savedSubs === 'object') channelSubs = savedSubs;
  } catch (_) {}`
  }

  function playChime() {
    if (!CONFIG.playSoundCue) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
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
    } catch (_) {}
  }

  function showMessageToast(text) {
    if (!CONFIG.showOnPageBadge || !document.body) return;
    let el = document.getElementById('chestclaim-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'chestclaim-toast';
      Object.assign(el.style, {
        position: 'fixed',
        bottom: '16px',
        left: '16px',
        zIndex: '99999',
        padding: '8px 12px',
        borderRadius: '6px',
        background: '#15171E',
        border: '1px solid #2E3244',
        color: '#F1F3F9',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '12px',
        fontWeight: '600',
        boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
        opacity: '0',
        transform: 'translateY(6px)',
        transition: 'opacity 180ms ease, transform 180ms ease',
        pointerEvents: 'none',
      });
      document.body.appendChild(el);
    }
    el.textContent = text;
    requestAnimationFrame(() => {
      el.style.opacity = '1';
      el.style.transform = 'translateY(0)';
    });
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
    }, 2600);
  }

  function showToast(points, channel, channelCount) {
    showMessageToast('+' + points + ' pts on #' + channel + ' (' + channelCount + ' claimed)');
  }

  function findBonusButton() {
    for (const selector of CONFIG.selectors) {
      try {
        const match = document.querySelector(selector);
        if (!match) continue;
        const button = match.tagName === 'BUTTON' ? match : match.closest('button');
        if (button && !button.disabled && button.offsetParent !== null) {
          return button;
        }
      } catch (_) {}
    }
    return null;
  }

  function detectDomSubTier(btn) {
    // 1. Check if the bonus button itself explicitly displays +60 / +70 / +100
    if (btn) {
      const btnHint = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.textContent || '')).trim();
      if (/\\+100\\b|\\b2x\\b/i.test(btnHint)) return 'tier3';
      if (/\\+70\\b|\\b1\\.4x\\b/i.test(btnHint)) return 'tier2';
      if (/\\+60\\b|\\b1\\.2x\\b/i.test(btnHint)) return 'tier1';
    }

    // 2. Inspect Twitch's active subscription button in the channel page DOM
    const subSelectors = [
      '[data-a-target="subscribed-button"]',
      '[data-test-selector="subscribed-button"]',
      'button[aria-label*="Manage" i][aria-label*="Sub" i]',
      'button[aria-label*="Subscribed" i]'
    ];
    for (const sel of subSelectors) {
      try {
        const el = document.querySelector(sel);
        if (!el) continue;
        const text = ((el.getAttribute('aria-label') || '') + ' ' + (el.textContent || '')).trim();
        if (/\\bgift\\b/i.test(text) && !/\\bsubscribed\\b/i.test(text)) continue;
        if (/tier\\s*3|\\b2x\\b/i.test(text)) return 'tier3';
        if (/tier\\s*2|\\b1\\.4x\\b/i.test(text)) return 'tier2';
        return 'tier1';
      } catch (_) {}
    }

    // 3. Check generic subscribe button to confirm if the user is NOT subscribed
    try {
      const subBtn = document.querySelector('[data-a-target="subscribe-button"], [data-test-selector="subscribe-button"]');
      if (subBtn) {
        const text = ((subBtn.getAttribute('aria-label') || '') + ' ' + (subBtn.textContent || '')).trim();
        if (/\\b(subscribed|manage\\s+(your\\s+)?sub(scription)?|resubscribe)\\b/i.test(text) && !/\\bgift\\b/i.test(text)) {
          if (/tier\\s*3|\\b2x\\b/i.test(text)) return 'tier3';
          if (/tier\\s*2|\\b1\\.4x\\b/i.test(text)) return 'tier2';
          return 'tier1';
        }
        return 'none';
      }
    } catch (_) {}

    // 4. Not visible (e.g. popout/embed chat-only iframe)
    return null;
  }

  function resolveBonusInfo(channel, btn) {
    const pref = channelSubs[channel] || 'auto';
    if (pref !== 'auto' && Object.prototype.hasOwnProperty.call(SUB_BONUS_POINTS, pref)) {
      return { tier: pref, points: SUB_BONUS_POINTS[pref] };
    }
    const domTier = detectDomSubTier(btn);
    if (domTier && Object.prototype.hasOwnProperty.call(SUB_BONUS_POINTS, domTier)) {
      return { tier: domTier, points: SUB_BONUS_POINTS[domTier] };
    }
    const prevDetected = channelStats[channel] && channelStats[channel].detectedSub;
    if (prevDetected && Object.prototype.hasOwnProperty.call(SUB_BONUS_POINTS, prevDetected)) {
      return { tier: prevDetected, points: SUB_BONUS_POINTS[prevDetected] };
    }
    return { tier: 'none', points: SUB_BONUS_POINTS.none };
  }

  function recordClaimDirectStorage(channel, points, subTier, timestamp) {
    try {
      chrome.storage.local.get(['chestclaimChannelStats'], (res) => {
        if (chrome.runtime && chrome.runtime.lastError) {
          console.warn('[ChestClaim] storage.get error:', chrome.runtime.lastError.message);
          return;
        }
        const today = getLocalDayKey(timestamp);
        const rawStats = (res && res.chestclaimChannelStats && typeof res.chestclaimChannelStats === 'object')
          ? { ...res.chestclaimChannelStats }
          : { ...channelStats };
        const swept = CONFIG.resetAtMidnight
          ? applyMidnightResetToStats(rawStats, today, timestamp)
          : { stats: rawStats, changed: false, wipedCount: 0 };
        const stats = swept.stats;
        const prev = stats[channel] || { count: 0, points: 0, lastTime: 0 };
        const prevTotalCount = Math.max(Number(prev.totalCount !== undefined ? prev.totalCount : prev.count || 0), Number(prev.count || 0));
        const prevTotalPoints = Math.max(Number(prev.totalPoints !== undefined ? prev.totalPoints : prev.points || 0), Number(prev.points || 0));
        const nextEntry = {
          count: Number(prev.count || 0) + 1,
          points: Number(prev.points || 0) + points,
          totalCount: prevTotalCount + 1,
          totalPoints: prevTotalPoints + points,
          lastTime: timestamp,
          lastPoints: points,
          detectedSub: subTier,
          dayKey: today
        };
        stats[channel] = nextEntry;
        channelStats = stats;
        chrome.storage.local.set(
          {
            chestclaimChannelStats: stats,
            chestclaimLastChannel: channel,
            chestclaimLastTime: nextEntry.lastTime
          },
          () => {
            if (chrome.runtime && chrome.runtime.lastError) {
              console.warn('[ChestClaim] storage.set error:', chrome.runtime.lastError.message);
              return;
            }
            showToast(points, channel, nextEntry.count);
          }
        );
      });
    } catch (_) {
      cleanupOrphaned();
    }
  }

  function recordClaim(btn) {
    if (!isActiveInstance()) {
      cleanupOrphaned();
      return;
    }
    const channel = getChannelName();
    const timestamp = Date.now();
    const today = getLocalDayKey(timestamp);
    const bonus = resolveBonusInfo(channel, btn);
    const points = bonus.points;
    const subTier = bonus.tier;
    playChime();

    ${
      isExt
        ? `if (typeof chrome !== 'undefined') {
      if (!isExtContextValid()) {
        showToast(points, channel + ' (refresh tab to sync)', 1);
        cleanupOrphaned();
        return;
      }
      try {
        chrome.runtime.sendMessage(
          { type: 'CHESTCLAIM_RECORD', channel, points, subTier, timestamp, dayKey: today },
          (resp) => {
            if (!isActiveInstance() || !isExtContextValid()) return;
            if (chrome.runtime && chrome.runtime.lastError) {
              recordClaimDirectStorage(channel, points, subTier, timestamp);
              return;
            }
            if (resp && resp.ok && resp.entry) {
              channelStats = { ...channelStats, [channel]: resp.entry };
              showToast(points, channel, resp.entry.count);
            } else {
              recordClaimDirectStorage(channel, points, subTier, timestamp);
            }
          }
        );
      } catch (_) {
        recordClaimDirectStorage(channel, points, subTier, timestamp);
      }
      return;
    }`
        : `try {
      const saved = JSON.parse(localStorage.getItem('chestclaim_channel_stats') || '{}');
      if (saved && typeof saved === 'object') channelStats = saved;
    } catch (_) {}
    const swept = CONFIG.resetAtMidnight
      ? applyMidnightResetToStats(channelStats, today, timestamp)
      : { stats: channelStats, changed: false, wipedCount: 0 };
    channelStats = swept.stats;
    const prev = channelStats[channel] || { count: 0, points: 0, lastTime: 0 };
    const prevTotalCount = Math.max(Number(prev.totalCount !== undefined ? prev.totalCount : prev.count || 0), Number(prev.count || 0));
    const prevTotalPoints = Math.max(Number(prev.totalPoints !== undefined ? prev.totalPoints : prev.points || 0), Number(prev.points || 0));
    const nextEntry = {
      count: Number(prev.count || 0) + 1,
      points: Number(prev.points || 0) + points,
      totalCount: prevTotalCount + 1,
      totalPoints: prevTotalPoints + points,
      lastTime: timestamp,
      lastPoints: points,
      detectedSub: subTier,
      dayKey: today
    };
    channelStats[channel] = nextEntry;
    try {
      localStorage.setItem('chestclaim_channel_stats', JSON.stringify(channelStats));
    } catch (_) {}
    showToast(points, channel, nextEntry.count);`
    }
  }

  let recoverTimerId = null;
  let lastSoftRecoverAt = 0;
  let softRecoverAttempts = 0;
  let errorFirstSeenAt = 0;

  function findPlayerErrorOverlay() {
    const playerRoot = document.querySelector('[data-a-target="video-player"], .video-player');
    if (!playerRoot) return null;
    const gateSelectors = [
      '[data-a-target="player-overlay-content-gate"]',
      '.content-overlay-gate',
      '[data-test-selector="content-overlay-gate"]'
    ];
    for (const sel of gateSelectors) {
      const gates = playerRoot.querySelectorAll(sel);
      for (const gate of gates) {
        if (!gate || gate.offsetParent === null) continue;
        const text = (gate.textContent || '').replace(/\\s+/g, ' ').trim();
        if (!text) continue;
        const codeMatch = text.match(/\\b(?:error\\s*#?\\s*|#)(1000|2000|3000|4000|5000)\\b/i);
        const phraseMatch = /\\b(click here to reload player|there was a network error|video download was cancelled|media resource could not be decoded)\\b/i.test(text);
        if (codeMatch || phraseMatch) {
          return {
            gate,
            code: codeMatch ? '#' + codeMatch[1] : 'playback error'
          };
        }
      }
    }
    return null;
  }

  function findOverlayReloadButton(gate) {
    const buttons = gate.querySelectorAll('button, [role="button"]');
    for (const b of buttons) {
      const label = ((b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '')).trim();
      if (/\\b(reload|try again|refresh|retry)\\b/i.test(label) && !b.disabled) {
        return b;
      }
    }
    return null;
  }

  function checkStreamPlayerError() {
    if (!CONFIG.autoRecoverErrors || !enabled) return;
    if (!isActiveInstance() || ${isExt ? '!isExtContextValid()' : 'false'}) return;

    const found = findPlayerErrorOverlay();
    if (!found) {
      errorFirstSeenAt = 0;
      softRecoverAttempts = 0;
      return;
    }

    const now = Date.now();
    if (!errorFirstSeenAt) errorFirstSeenAt = now;
    if (recoverTimerId !== null) return;

    const reloadBtn = findOverlayReloadButton(found.gate);
    if (reloadBtn && softRecoverAttempts < 2 && now - lastSoftRecoverAt > 12000) {
      recoverTimerId = setTimeout(() => {
        recoverTimerId = null;
        if (!isActiveInstance() || !CONFIG.autoRecoverErrors || !enabled) return;
        const stillErr = findPlayerErrorOverlay();
        if (!stillErr) return;
        const btn = findOverlayReloadButton(stillErr.gate);
        if (btn && btn.isConnected) {
          lastSoftRecoverAt = Date.now();
          softRecoverAttempts += 1;
          showMessageToast('Recovering stream (' + stillErr.code + ')...');
          btn.click();
          console.debug('[ChestClaim] Clicked Reload Player for', stillErr.code);
        }
      }, 1500);
      return;
    }

    // Fallback: safe tab reload if player reload button did not clear the error
    if (now - errorFirstSeenAt >= 6000 && (!reloadBtn || softRecoverAttempts >= 2)) {
      try {
        const lastTabReload = Number(sessionStorage.getItem('chestclaim_last_err_reload') || 0);
        const winStart = Number(sessionStorage.getItem('chestclaim_err_win_start') || 0);
        let winCount = Number(sessionStorage.getItem('chestclaim_err_win_count') || 0);
        if (now - winStart > 5 * 60 * 1000) {
          winCount = 0;
          sessionStorage.setItem('chestclaim_err_win_start', String(now));
        }
        if (now - lastTabReload < 45000 || winCount >= 3) return;
        recoverTimerId = setTimeout(() => {
          recoverTimerId = null;
          if (!isActiveInstance() || !CONFIG.autoRecoverErrors || !enabled) return;
          if (!findPlayerErrorOverlay()) return;
          sessionStorage.setItem('chestclaim_last_err_reload', String(Date.now()));
          sessionStorage.setItem('chestclaim_err_win_count', String(winCount + 1));
          showMessageToast('Refreshing tab to recover stream...');
          setTimeout(() => location.reload(), 650);
        }, 1200);
      } catch (_) {}
    }
  }

  let switchTimerId = null;
  let offlineFirstSeenAt = 0;

  function isTopChannelPage() {
    if (window.top !== window.self) return false;
    const parts = (location.pathname || '').split('/').filter(Boolean);
    if (parts.length !== 1) return false;
    const ch = getChannelName(location.pathname);
    return ch && ch !== 'twitch';
  }

  function isStreamOffline() {
    const video = document.querySelector('video');
    if (video && !video.paused && !video.ended && video.readyState >= 2) return false;
    if (document.querySelector('[data-test-selector="raid-banner"], .raid-banner')) return false;
    if (findPlayerErrorOverlay()) return false;

    const offlineSelectors = [
      '[data-a-target="player-overlay-offline-card"]',
      '[data-test-selector="stream-status-offline"]',
      '.channel-status-info--offline',
      '.offline-embeds--video'
    ];
    for (const sel of offlineSelectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return true;
    }

    const statusEls = document.querySelectorAll('[data-a-target="stream-status"], .channel-info-content p, .channel-info-content span');
    for (const el of statusEls) {
      if (el && el.offsetParent !== null && /^\\s*offline\\s*$/i.test(el.textContent || '')) {
        return true;
      }
    }
    return false;
  }

  function parseFallbackList() {
    return String(CONFIG.fallbackChannels || '')
      .split(/[,\\s]+/)
      .map((s) => s.trim().replace(/^https?:\\/\\/(www\\.)?twitch\\.tv\\//i, '').replace(/^[#@/]+/, '').split('/')[0].toLowerCase())
      .filter((s) => /^[a-z0-9_]{2,25}$/.test(s));
  }

  function pickFallbackChannel(currentChannel) {
    const now = Date.now();
    let skipMap = {};
    try {
      const raw = JSON.parse(sessionStorage.getItem('chestclaim_offline_skip') || '{}');
      if (raw && typeof raw === 'object') {
        for (const [k, ts] of Object.entries(raw)) {
          if (now - Number(ts) < 5 * 60 * 1000) skipMap[k] = Number(ts);
        }
      }
    } catch (_) {}
    skipMap[currentChannel] = now;
    try {
      sessionStorage.setItem('chestclaim_offline_skip', JSON.stringify(skipMap));
    } catch (_) {}

    const list = parseFallbackList();
    if (list.length > 0) {
      for (const ch of list) {
        if (ch !== currentChannel && !skipMap[ch]) return ch;
      }
      return null;
    }

    // Fallback to top live Followed channel in Twitch left sidebar
    const cards = document.querySelectorAll('a[data-a-target="side-nav-card"], [data-test-selector="followed-channel"] a[href^="/"]');
    for (const card of cards) {
      const href = card.getAttribute('href') || '';
      const parts = href.split('/').filter(Boolean);
      if (parts.length !== 1) continue;
      const candidate = parts[0].toLowerCase();
      if (!/^[a-z0-9_]{2,25}$/.test(candidate)) continue;
      if (candidate === currentChannel || skipMap[candidate]) continue;
      const text = ((card.getAttribute('aria-label') || '') + ' ' + (card.textContent || '')).toLowerCase();
      if (text.includes('offline')) continue;
      const hasLiveDot = Boolean(card.querySelector('.side-nav-card__live-status, [data-a-target="side-nav-live-status"], .tw-channel-status-indicator'));
      if (hasLiveDot || /\\d/.test(text)) {
        return candidate;
      }
    }
    return null;
  }

  function checkRaidAndOffline() {
    if (!CONFIG.autoSwitchOffline || !enabled) return;
    if (!isActiveInstance() || ${isExt ? '!isExtContextValid()' : 'false'}) return;

    // 1. Auto-join outgoing raid banner if a Join button is present
    const raidBanner = document.querySelector('[data-test-selector="raid-banner"], .raid-banner');
    if (raidBanner) {
      const buttons = raidBanner.querySelectorAll('button, [role="button"]');
      for (const b of buttons) {
        const label = ((b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '')).trim();
        if (/^join(\\s+raid)?$/i.test(label) && !b.disabled && b.dataset.ccRaidJoined !== '1') {
          b.dataset.ccRaidJoined = '1';
          showMessageToast('Joining outgoing raid...');
          setTimeout(() => {
            if (b.isConnected && isActiveInstance() && CONFIG.autoSwitchOffline && enabled) {
              b.click();
            }
          }, 1200);
          break;
        }
      }
      offlineFirstSeenAt = 0;
      return;
    }

    // 2. Switch to a fallback channel if stream stays offline on a full channel page
    if (!isTopChannelPage()) {
      offlineFirstSeenAt = 0;
      return;
    }

    if (!isStreamOffline()) {
      offlineFirstSeenAt = 0;
      return;
    }

    const now = Date.now();
    if (!offlineFirstSeenAt) offlineFirstSeenAt = now;
    if (switchTimerId !== null || now - offlineFirstSeenAt < 18000) return;

    try {
      const lastSwitch = Number(sessionStorage.getItem('chestclaim_last_switch_at') || 0);
      if (now - lastSwitch < 45000) return;
    } catch (_) {}

    const currentChannel = getChannelName();
    const nextChannel = pickFallbackChannel(currentChannel);
    if (!nextChannel) return;

    switchTimerId = setTimeout(() => {
      switchTimerId = null;
      if (!isActiveInstance() || !CONFIG.autoSwitchOffline || !enabled) return;
      if (!isStreamOffline()) return;
      try {
        sessionStorage.setItem('chestclaim_last_switch_at', String(Date.now()));
      } catch (_) {}
      showMessageToast('#' + currentChannel + ' offline · Switching to #' + nextChannel + '...');
      setTimeout(() => {
        location.assign('https://www.twitch.tv/' + nextChannel);
      }, 900);
    }, 1000);
  }

  function checkMidnightResetDirectStorage(today, nowTs) {
    try {
      chrome.storage.local.get(['chestclaimChannelStats'], (res) => {
        if (chrome.runtime && chrome.runtime.lastError) return;
        const swept = applyMidnightResetToStats(res && res.chestclaimChannelStats, today, nowTs);
        if (!swept.changed) return;
        channelStats = swept.stats;
        chrome.storage.local.set({ chestclaimChannelStats: swept.stats }, () => {
          if (chrome.runtime && chrome.runtime.lastError) return;
          if (swept.wipedCount > 0) {
            showMessageToast('New day (00:00) · Chest counters reset');
          }
        });
      });
    } catch (_) {
      cleanupOrphaned();
    }
  }

  function checkMidnightReset() {
    if (!CONFIG.resetAtMidnight || !enabled) return;
    if (!isActiveInstance() || ${isExt ? '!isExtContextValid()' : 'false'}) return;
    const nowTs = Date.now();
    const today = getLocalDayKey(nowTs);
    const dayRolled = lastCheckedDayKey !== today;
    if (!dayRolled && nowTs - lastDayCheckAt < 60000) return;
    lastCheckedDayKey = today;
    lastDayCheckAt = nowTs;

    ${
      isExt
        ? `if (typeof chrome !== 'undefined' && isExtContextValid()) {
      try {
        chrome.runtime.sendMessage(
          { type: 'CHESTCLAIM_CHECK_DAY_RESET', dayKey: today, nowTs },
          (resp) => {
            if (!isActiveInstance() || !isExtContextValid()) return;
            if (chrome.runtime && chrome.runtime.lastError) {
              checkMidnightResetDirectStorage(today, nowTs);
              return;
            }
            if (resp && resp.ok && resp.stats) {
              channelStats = resp.stats;
              if (resp.wipedCount > 0) {
                showMessageToast('New day (00:00) · Chest counters reset');
              }
            }
          }
        );
      } catch (_) {
        checkMidnightResetDirectStorage(today, nowTs);
      }
      return;
    }`
        : `try {
      const saved = JSON.parse(localStorage.getItem('chestclaim_channel_stats') || '{}');
      if (saved && typeof saved === 'object') channelStats = saved;
    } catch (_) {}
    const swept = applyMidnightResetToStats(channelStats, today, nowTs);
    if (!swept.changed) return;
    channelStats = swept.stats;
    try {
      localStorage.setItem('chestclaim_channel_stats', JSON.stringify(channelStats));
    } catch (_) {}
    if (swept.wipedCount > 0) {
      showMessageToast('New day (00:00) · Chest counters reset');
    }`
    }
  }

  function attemptClaim(source) {
    if (!isActiveInstance() || ${isExt ? '!isExtContextValid()' : 'false'}) {
      cleanupOrphaned();
      return;
    }
    if (!enabled) return;
    checkMidnightReset();
    checkStreamPlayerError();
    checkRaidAndOffline();
    if (CONFIG.onlyWhenTabVisible && document.visibilityState !== 'visible') return;

    const btn = findBonusButton();
    if (!btn) return;
    if (btn.dataset.ccQueuedBy === INSTANCE_ID || btn.dataset.ccInstanceHandled === INSTANCE_ID) return;

    btn.dataset.ccQueuedBy = INSTANCE_ID;
    const spread = Math.max(0, CONFIG.maxDelayMs - CONFIG.minDelayMs);
    const delay = CONFIG.minDelayMs + Math.floor(Math.random() * (spread + 1));

    setTimeout(() => {
      if (!isActiveInstance() || ${isExt ? '!isExtContextValid()' : 'false'}) {
        cleanupOrphaned();
        return;
      }
      if (!enabled || !btn.isConnected || btn.disabled || btn.dataset.ccInstanceHandled === INSTANCE_ID) {
        if (btn) delete btn.dataset.ccQueuedBy;
        return;
      }
      btn.dataset.ccInstanceHandled = INSTANCE_ID;
      try {
        btn.click();
      } finally {
        delete btn.dataset.ccQueuedBy;
        recordClaim(btn);
      }
      console.debug('[ChestClaim] Claimed bonus chest via', source, 'after', delay + 'ms');
    }, delay);
  }

  function startFallbackScanner() {
    if (pollTimerId !== null) clearInterval(pollTimerId);
    pollTimerId = setInterval(() => attemptClaim('Fallback Scan'), CONFIG.pollIntervalMs);
  }

  // Primary: React instantly when Twitch inserts the bonus chest into chat footer
  let scheduledScan = false;
  const observer = new MutationObserver(() => {
    if (!isActiveInstance() || ${isExt ? '!isExtContextValid()' : 'false'}) {
      cleanupOrphaned();
      return;
    }
    if (scheduledScan) return;
    scheduledScan = true;
    requestAnimationFrame(() => {
      scheduledScan = false;
      attemptClaim('MutationObserver');
    });
  });

  // Also capture manual user clicks (or clicks from any pre-reload script) so stats & timer always reset
  function onDocumentClick(e) {
    if (!isActiveInstance() || ${isExt ? '!isExtContextValid()' : 'false'}) {
      cleanupOrphaned();
      return;
    }
    const targetEl = e.target instanceof Element ? e.target : (e.target && e.target.parentElement);
    if (!targetEl) return;
    for (const selector of CONFIG.selectors) {
      try {
        const match = targetEl.closest(selector);
        if (match) {
          const btn = match.tagName === 'BUTTON' ? match : match.closest('button');
          if (btn && btn.dataset.ccInstanceHandled !== INSTANCE_ID) {
            btn.dataset.ccInstanceHandled = INSTANCE_ID;
            recordClaim(btn);
          }
          break;
        }
      } catch (_) {}
    }
  }

  function cleanupOrphaned() {
    if (pollTimerId !== null) {
      clearInterval(pollTimerId);
      pollTimerId = null;
    }
    if (recoverTimerId !== null) {
      clearTimeout(recoverTimerId);
      recoverTimerId = null;
    }
    if (switchTimerId !== null) {
      clearTimeout(switchTimerId);
      switchTimerId = null;
    }
    observer.disconnect();
    document.removeEventListener('click', onDocumentClick, true);
    if (storageListener && typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      try {
        chrome.storage.onChanged.removeListener(storageListener);
      } catch (_) {}
      storageListener = null;
    }
  }

  document.addEventListener('click', onDocumentClick, true);

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  } else {
    window.addEventListener('DOMContentLoaded', () => {
      if (isActiveInstance() && document.body) {
        observer.observe(document.body, { childList: true, subtree: true });
      }
    });
  }

  // Secondary: Low-overhead fallback scan for SPA route transitions
  startFallbackScanner();
  attemptClaim('Initial Scan');
})();`;
}

export function generateUserscript(config: ClickerConfig): string {
  const core = generateCoreScript(config, 'userscript');
  return `// ==UserScript==
// @name         ChestClaim — Twitch Channel Points Auto-Clicker
// @namespace    https://chestclaim.local/
// @version      1.0.0
// @description  Automatically clicks the Twitch Channel Points bonus chest under chat with human-like reaction jitter.
// @author       ChestClaim
// @match        https://www.twitch.tv/*
// @match        https://twitch.tv/*
// @icon         https://www.twitch.tv/favicon.ico
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${core}
`;
}

export function generateBookmarklet(config: ClickerConfig): string {
  const selectors = JSON.stringify(config.customSelectors);
  const minD = config.minDelayMs;
  const maxD = Math.max(minD, config.maxDelayMs);
  const poll = config.pollIntervalMs;

  const inline = `(() => {
    if (window.__chestClaimActive) { alert('ChestClaim is already running on this Twitch tab.'); return; }
    window.__chestClaimActive = true;
    const sels = ${selectors};
    const scan = () => {
      for (const s of sels) {
        const el = document.querySelector(s);
        const btn = el ? (el.tagName === 'BUTTON' ? el : el.closest('button')) : null;
        if (btn && !btn.disabled && btn.dataset.cc !== '1') {
          btn.dataset.cc = '1';
          const d = ${minD} + Math.floor(Math.random() * ${maxD - minD + 1});
          setTimeout(() => { if (btn.isConnected) btn.click(); }, d);
          break;
        }
      }
    };
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    setInterval(scan, ${poll});
    scan();
    console.log('[ChestClaim] Bookmarklet active on Twitch.');
  })();`;

  return `javascript:${encodeURIComponent(inline.replace(/\s+/g, ' ').trim())}`;
}

export function generateConsoleSnippet(config: ClickerConfig): string {
  return generateCoreScript(config, 'userscript');
}

function createExtensionIconBase64(size: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable');
  }

  const r = Math.round(size * 0.22);
  ctx.fillStyle = '#7C3AED';
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(size - r, 0);
  ctx.quadraticCurveTo(size, 0, size, r);
  ctx.lineTo(size, size - r);
  ctx.quadraticCurveTo(size, size, size - r, size);
  ctx.lineTo(r, size);
  ctx.quadraticCurveTo(0, size, 0, size - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fill();

  const pad = size * 0.24;
  const w = size - pad * 2;
  const h = size * 0.44;
  const y = size * 0.34;
  ctx.fillStyle = '#16A34A';
  ctx.fillRect(pad, y, w, h);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(pad, y + h * 0.32, w, Math.max(2, size * 0.08));
  const latchW = Math.max(2, size * 0.16);
  ctx.fillRect(size / 2 - latchW / 2, y + h * 0.22, latchW, Math.max(3, size * 0.28));

  const dataUrl = canvas.toDataURL('image/png');
  return dataUrl.split(',')[1];
}

export async function buildExtensionZip(config: ClickerConfig): Promise<Blob> {
  const zip = new JSZip();

  const manifest = {
    manifest_version: 3,
    name: 'ChestClaim - Twitch Bonus Points Auto-Clicker',
    version: '1.8.0',
    description:
      'Automatically claims Twitch Channel Points bonus chests under chat using MutationObserver and human-like reaction timing.',
    permissions: ['storage', 'activeTab', 'scripting'],
    host_permissions: ['https://www.twitch.tv/*', 'https://twitch.tv/*'],
    background: {
      service_worker: 'background.js',
    },
    icons: {
      '16': 'icons/icon16.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
    action: {
      default_popup: 'popup.html',
      default_title: 'ChestClaim',
    },
    content_scripts: [
      {
        matches: ['https://www.twitch.tv/*', 'https://twitch.tv/*'],
        js: ['content.js'],
        run_at: 'document_idle',
        all_frames: true,
      },
    ],
  };

  const backgroundJs = `let storageQueue = Promise.resolve();

function getLocalDayKey(ts) {
  const d = ts ? new Date(ts) : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function applyMidnightResetToStats(rawStats, today, nowTs) {
  const src = rawStats && typeof rawStats === 'object' ? rawStats : {};
  const next = {};
  let changed = false;
  let wipedCount = 0;
  for (const [ch, entry] of Object.entries(src)) {
    if (!entry || typeof entry !== 'object') continue;
    const effectiveDay = entry.dayKey || (entry.lastTime ? getLocalDayKey(Number(entry.lastTime)) : '');
    const hasProgress = Number(entry.count || 0) > 0 || Number(entry.points || 0) > 0;
    const totalCount = Math.max(Number(entry.totalCount !== undefined ? entry.totalCount : entry.count || 0), Number(entry.count || 0));
    const totalPoints = Math.max(Number(entry.totalPoints !== undefined ? entry.totalPoints : entry.points || 0), Number(entry.points || 0));
    if (effectiveDay && effectiveDay !== today) {
      if (hasProgress) wipedCount += 1;
      changed = true;
      next[ch] = {
        count: 0,
        points: 0,
        totalCount,
        totalPoints,
        lastTime: Number(entry.lastTime || 0),
        lastPoints: 0,
        detectedSub: entry.detectedSub || 'none',
        dayKey: today,
        midnightResetAt: nowTs,
      };
    } else if (!entry.dayKey && entry.lastTime) {
      changed = true;
      next[ch] = { ...entry, totalCount, totalPoints, dayKey: today };
    } else if (entry.totalCount === undefined || entry.totalPoints === undefined) {
      changed = true;
      next[ch] = { ...entry, totalCount, totalPoints };
    } else {
      next[ch] = entry;
    }
  }
  return { stats: next, changed, wipedCount };
}

async function runMidnightSweep(dayKey, nowTs) {
  const res = await chrome.storage.local.get(['chestclaimChannelStats', 'chestclaimSettings']);
  const settings = res && res.chestclaimSettings && typeof res.chestclaimSettings === 'object'
    ? res.chestclaimSettings
    : {};
  if (settings.resetAtMidnight === false) {
    return {
      stats: (res && res.chestclaimChannelStats) || {},
      changed: false,
      wipedCount: 0,
    };
  }
  const today = String(dayKey || getLocalDayKey(nowTs));
  const ts = Number(nowTs || Date.now());
  const swept = applyMidnightResetToStats(res && res.chestclaimChannelStats, today, ts);
  if (swept.changed) {
    await chrome.storage.local.set({ chestclaimChannelStats: swept.stats });
  }
  return swept;
}

async function injectIntoOpenTwitchTabs() {
  try {
    const tabs = await chrome.tabs.query({
      url: ['https://www.twitch.tv/*', 'https://twitch.tv/*'],
    });
    for (const tab of tabs) {
      if (!tab.id) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ['content.js'],
        });
      } catch (_) {}
    }
  } catch (_) {}
}

chrome.runtime.onInstalled.addListener(() => {
  storageQueue = storageQueue.then(() => runMidnightSweep()).catch(() => {});
  injectIntoOpenTwitchTabs();
});

chrome.runtime.onStartup.addListener(() => {
  storageQueue = storageQueue.then(() => runMidnightSweep()).catch(() => {});
  injectIntoOpenTwitchTabs();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === 'CHESTCLAIM_CHECK_DAY_RESET') {
    const run = storageQueue.then(() => runMidnightSweep(msg.dayKey, msg.nowTs));
    storageQueue = run.catch(() => {});
    run
      .then((res) => sendResponse({ ok: true, stats: res.stats, changed: res.changed, wipedCount: res.wipedCount }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === 'CHESTCLAIM_RECORD') {
    const run = storageQueue.then(async () => {
      const channel = String(msg.channel || 'twitch');
      const rawPoints = Number(msg.points);
      const points = [50, 60, 70, 100].includes(rawPoints) ? rawPoints : 50;
      const subTier = typeof msg.subTier === 'string' ? msg.subTier : 'none';
      const now = Number(msg.timestamp || Date.now());
      const today = String(msg.dayKey || getLocalDayKey(now));
      const res = await chrome.storage.local.get(['chestclaimChannelStats', 'chestclaimSettings']);
      const settings = res && res.chestclaimSettings && typeof res.chestclaimSettings === 'object'
        ? res.chestclaimSettings
        : {};
      const rawStats =
        res && res.chestclaimChannelStats && typeof res.chestclaimChannelStats === 'object'
          ? { ...res.chestclaimChannelStats }
          : {};
      const stats = settings.resetAtMidnight === false
        ? rawStats
        : applyMidnightResetToStats(rawStats, today, now).stats;
      const prev = stats[channel] || { count: 0, points: 0, lastTime: 0 };
      const prevTotalCount = Math.max(Number(prev.totalCount !== undefined ? prev.totalCount : prev.count || 0), Number(prev.count || 0));
      const prevTotalPoints = Math.max(Number(prev.totalPoints !== undefined ? prev.totalPoints : prev.points || 0), Number(prev.points || 0));
      const nextEntry = {
        count: Number(prev.count || 0) + 1,
        points: Number(prev.points || 0) + points,
        totalCount: prevTotalCount + 1,
        totalPoints: prevTotalPoints + points,
        lastTime: now,
        lastPoints: points,
        detectedSub: subTier,
        dayKey: today,
      };
      stats[channel] = nextEntry;
      await chrome.storage.local.set({
        chestclaimChannelStats: stats,
        chestclaimLastChannel: channel,
        chestclaimLastTime: now,
      });
      return nextEntry;
    });
    storageQueue = run.catch(() => {});
    run
      .then((entry) => sendResponse({ ok: true, entry }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});`;

  const popupHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>ChestClaim</title>
  <link rel="stylesheet" href="popup.css" />
</head>
<body>
  <div class="wrap">
    <div class="top">
      <span class="brand">ChestClaim <span class="version">v1.8.0</span></span>
      <button id="toggleBtn" class="toggle">Active</button>
    </div>

    <div class="channel-bar">
      <label for="channelSelect" class="channel-label">Channel</label>
      <select id="channelSelect" class="select channel-select"></select>
    </div>

    <div class="channel-bar">
      <label for="subTierSelect" class="channel-label">Sub Bonus</label>
      <select id="subTierSelect" class="select channel-select">
        <option value="auto">Auto-detect (+50 to +100)</option>
        <option value="none">No Sub (+50 pts)</option>
        <option value="tier1">Tier 1 Sub (+60 pts)</option>
        <option value="tier2">Tier 2 Sub (+70 pts)</option>
        <option value="tier3">Tier 3 Sub (+100 pts)</option>
      </select>
    </div>

    <div class="stats">
      <div class="stat">
        <span class="label">Chests Claimed</span>
        <div class="stat-nums">
          <span id="countVal" class="value">0</span>
          <span id="totalCountVal" class="total-val" title="Running all-time total (never resets at midnight)">Total 0</span>
        </div>
      </div>
      <div class="stat">
        <span class="label">Est. Points</span>
        <div class="stat-nums">
          <span id="pointsVal" class="value">0</span>
          <span id="totalPointsVal" class="total-val" title="Running all-time total (never resets at midnight)">Total 0</span>
        </div>
      </div>
    </div>

    <div class="countdown-box">
      <div class="countdown-row">
        <span class="label" style="margin-bottom:0">Next Est. Claim</span>
        <div class="countdown-right">
          <span id="nextClaimVal" class="countdown-val">Waiting for 1st chest</span>
          <button id="restartTimerBtn" type="button" class="mini-btn" title="Restart 15:00 timer from now">15m</button>
        </div>
      </div>
      <div class="progress-track">
        <div id="nextClaimBar" class="progress-fill"></div>
      </div>
    </div>

    <div class="meta">
      <span id="lastMeta">Ready on any open twitch.tv stream tab.</span>
    </div>

    <div id="channelListWrap" class="channel-list-wrap">
      <div class="section-head">
        <span class="section-title">Channel Breakdown</span>
        <span id="channelCountMeta" class="mono-muted">0 channels</span>
      </div>
      <div id="channelList" class="channel-list"></div>
    </div>

    <div class="divider"></div>

    <div class="settings">
      <div class="section-head">
        <span class="section-title">Live Settings</span>
        <span id="savedNotice" class="saved-notice"></span>
      </div>

      <div class="field">
        <div class="field-row">
          <label for="minDelayInput">Min Delay</label>
          <span id="minDelayVal" class="mono-val">450 ms</span>
        </div>
        <input id="minDelayInput" type="range" min="100" max="3000" step="50" />
      </div>

      <div class="field">
        <div class="field-row">
          <label for="maxDelayInput">Max Delay</label>
          <span id="maxDelayVal" class="mono-val">1400 ms</span>
        </div>
        <input id="maxDelayInput" type="range" min="200" max="5000" step="50" />
      </div>

      <div class="field-row">
        <label for="pollSelect">Fallback Scan</label>
        <select id="pollSelect" class="select">
          <option value="1500">1500 ms</option>
          <option value="2500">2500 ms</option>
          <option value="5000">5000 ms</option>
          <option value="10000">10000 ms</option>
        </select>
      </div>

      <label class="check-row">
        <input id="toastCheck" type="checkbox" />
        <span>Show claim toast on Twitch</span>
      </label>

      <label class="check-row">
        <input id="soundCheck" type="checkbox" />
        <span>Play audio chime on claim</span>
      </label>

      <label class="check-row">
        <input id="visibleCheck" type="checkbox" />
        <span>Pause when tab is hidden</span>
      </label>

      <label class="check-row">
        <input id="recoverCheck" type="checkbox" />
        <span>Auto-recover stream errors (#2000/#3000)</span>
      </label>

      <label class="check-row">
        <input id="switchCheck" type="checkbox" />
        <span>Auto-follow raids &amp; switch offline</span>
      </label>

      <div id="fallbackWrap" class="field">
        <input id="fallbackInput" type="text" class="text-input" placeholder="Fallback channels: shroud, summit1g" />
      </div>

      <label class="check-row">
        <input id="midnightCheck" type="checkbox" />
        <span>Reset chest count at midnight</span>
      </label>
    </div>

    <div class="actions-3">
      <button id="resetChannelBtn" class="btn-secondary">Reset Channel</button>
      <button id="resetAllBtn" class="btn-secondary">Reset All</button>
      <button id="resetSettingsBtn" class="btn-secondary">Reset Settings</button>
    </div>
  </div>
  <script src="popup.js"></script>
</body>
</html>`;

  const popupCss = `* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 324px;
  background: #0D0E12;
  color: #F1F3F9;
  font-family: system-ui, -apple-system, sans-serif;
  padding: 14px;
}
.wrap { display: flex; flex-direction: column; gap: 10px; }
.top { display: flex; align-items: center; justify-content: space-between; }
.brand { font-size: 15px; font-weight: 700; letter-spacing: -0.01em; display: inline-flex; align-items: baseline; gap: 6px; }
.version { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 10px; font-weight: 500; color: #9CA3AF; }
.toggle {
  border: 1px solid #262936;
  background: #16A34A;
  color: #FFFFFF;
  font-size: 12px;
  font-weight: 600;
  padding: 5px 11px;
  border-radius: 6px;
  cursor: pointer;
}
.toggle.paused { background: #1C1F28; color: #9CA3AF; }
.channel-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.channel-label { font-size: 11.5px; color: #9CA3AF; font-weight: 500; width: 64px; flex-shrink: 0; }
.channel-select { flex: 1; min-width: 0; }
.stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.stat {
  background: #15171E;
  border: 1px solid #262936;
  border-radius: 6px;
  padding: 9px 10px;
}
.label { display: block; font-size: 11px; color: #9CA3AF; margin-bottom: 3px; }
.stat-nums { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; }
.value { font-size: 17px; font-weight: 700; font-variant-numeric: tabular-nums; }
.total-val { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 10.5px; color: #9CA3AF; font-variant-numeric: tabular-nums; white-space: nowrap; }
.channel-right { display: flex; flex-direction: column; align-items: flex-end; gap: 1px; }
.total-sub { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 10px; color: #6B7280; font-variant-numeric: tabular-nums; }
.meta { font-size: 11px; color: #9CA3AF; line-height: 1.4; }
.countdown-box {
  background: #15171E;
  border: 1px solid #262936;
  border-radius: 6px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.countdown-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.countdown-right {
  display: flex;
  align-items: center;
  gap: 6px;
}
.mini-btn {
  background: #1C1F28;
  border: 1px solid #262936;
  color: #D1D5DB;
  font-size: 10px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 4px;
  cursor: pointer;
}
.mini-btn:hover { background: #262936; color: #FFFFFF; }
.countdown-val {
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 600;
  color: #F1F3F9;
}
.countdown-val.due { color: #4ADE80; }
.progress-track {
  width: 100%;
  height: 4px;
  background: #262936;
  border-radius: 2px;
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  width: 0%;
  background: #7C3AED;
  transition: width 300ms ease;
}
.progress-fill.due { background: #16A34A; }
.channel-list-wrap { display: flex; flex-direction: column; gap: 6px; }
.channel-list {
  display: flex;
  flex-direction: column;
  max-height: 108px;
  overflow-y: auto;
  border: 1px solid #262936;
  border-radius: 6px;
  background: #15171E;
}
.channel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 9px;
  font-size: 11.5px;
  color: #D1D5DB;
  background: transparent;
  border: 0;
  border-bottom: 1px solid #262936;
  text-align: left;
  cursor: pointer;
  width: 100%;
}
.channel-row:last-child { border-bottom: 0; }
.channel-row:hover { background: #1C1F28; }
.channel-row.active { background: #1C1F28; color: #FFFFFF; font-weight: 600; }
.channel-empty {
  padding: 8px 10px;
  font-size: 11px;
  color: #9CA3AF;
}
.mono-muted {
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: #9CA3AF;
}
.divider { height: 1px; background: #262936; }
.settings { display: flex; flex-direction: column; gap: 8px; }
.section-head { display: flex; align-items: center; justify-content: space-between; }
.section-title { font-size: 12px; font-weight: 600; color: #F1F3F9; }
.saved-notice { font-size: 11px; color: #4ADE80; min-height: 14px; }
.field { display: flex; flex-direction: column; gap: 4px; }
.field-row { display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; color: #D1D5DB; }
.mono-val { font-family: ui-monospace, SFMono-Regular, monospace; font-variant-numeric: tabular-nums; color: #F1F3F9; font-size: 11.5px; }
input[type="range"] { width: 100%; height: 4px; accent-color: #7C3AED; cursor: pointer; }
.select {
  background: #15171E;
  border: 1px solid #262936;
  color: #F1F3F9;
  border-radius: 5px;
  padding: 4px 7px;
  font-size: 11.5px;
  font-family: ui-monospace, SFMono-Regular, monospace;
}
.check-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: #D1D5DB;
  cursor: pointer;
}
.check-row input { width: 14px; height: 14px; accent-color: #7C3AED; cursor: pointer; }
.text-input {
  width: 100%;
  background: #0D0E12;
  border: 1px solid #262936;
  color: #F1F3F9;
  border-radius: 5px;
  padding: 5px 8px;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, monospace;
}
.text-input::placeholder { color: #6B7280; }
.actions-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; margin-top: 2px; }
.btn-secondary {
  background: #15171E;
  border: 1px solid #262936;
  color: #D1D5DB;
  font-size: 11px;
  font-weight: 500;
  padding: 7px 6px;
  border-radius: 6px;
  cursor: pointer;
  white-space: nowrap;
}
.btn-secondary:hover { background: #1C1F28; color: #FFFFFF; }`;

  const popupJs = `const DEFAULT_SETTINGS = {
  minDelayMs: ${config.minDelayMs},
  maxDelayMs: ${Math.max(config.minDelayMs, config.maxDelayMs)},
  pollIntervalMs: ${config.pollIntervalMs},
  onlyWhenTabVisible: ${config.onlyWhenTabVisible},
  showOnPageBadge: ${config.showOnPageBadge},
  playSoundCue: ${config.playSoundCue},
  autoRecoverErrors: ${config.autoRecoverErrors},
  autoSwitchOffline: ${config.autoSwitchOffline},
  fallbackChannels: ${JSON.stringify(config.fallbackChannels || '')},
  resetAtMidnight: ${config.resetAtMidnight}
};

const toggleBtn = document.getElementById('toggleBtn');
const channelSelect = document.getElementById('channelSelect');
const subTierSelect = document.getElementById('subTierSelect');
const countVal = document.getElementById('countVal');
const pointsVal = document.getElementById('pointsVal');
const totalCountVal = document.getElementById('totalCountVal');
const totalPointsVal = document.getElementById('totalPointsVal');
const nextClaimVal = document.getElementById('nextClaimVal');
const nextClaimBar = document.getElementById('nextClaimBar');
const restartTimerBtn = document.getElementById('restartTimerBtn');
const lastMeta = document.getElementById('lastMeta');
const channelList = document.getElementById('channelList');
const channelCountMeta = document.getElementById('channelCountMeta');
const resetChannelBtn = document.getElementById('resetChannelBtn');
const resetAllBtn = document.getElementById('resetAllBtn');
const resetSettingsBtn = document.getElementById('resetSettingsBtn');
const savedNotice = document.getElementById('savedNotice');

const minDelayInput = document.getElementById('minDelayInput');
const maxDelayInput = document.getElementById('maxDelayInput');
const minDelayVal = document.getElementById('minDelayVal');
const maxDelayVal = document.getElementById('maxDelayVal');
const pollSelect = document.getElementById('pollSelect');
const toastCheck = document.getElementById('toastCheck');
const soundCheck = document.getElementById('soundCheck');
const visibleCheck = document.getElementById('visibleCheck');
const recoverCheck = document.getElementById('recoverCheck');
const switchCheck = document.getElementById('switchCheck');
const fallbackWrap = document.getElementById('fallbackWrap');
const fallbackInput = document.getElementById('fallbackInput');
const midnightCheck = document.getElementById('midnightCheck');

let currentSettings = { ...DEFAULT_SETTINGS };
let selectedChannel = '';
let activeTabChannel = '';
let cachedData = {};
let noticeTimer = null;
let fallbackTimer = null;

function parseChannelFromUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.endsWith('twitch.tv')) return '';
    const parts = parsed.pathname.split('/').filter(Boolean);
    const first = (parts[0] || '').toLowerCase();
    const second = (parts[1] || '').toLowerCase();
    const reserved = new Set([
      '',
      'directory',
      'downloads',
      'jobs',
      'settings',
      'subscriptions',
      'inventory',
      'drops',
      'wallet',
      'videos',
      'friends',
      'search'
    ]);
    if ((first === 'popout' || first === 'moderator' || first === 'embed') && second) return second;
    if (first && !reserved.has(first)) return first;
    return '';
  } catch (_) {
    return '';
  }
}

function flashSaved(label) {
  savedNotice.textContent = label || 'Synced';
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    savedNotice.textContent = '';
  }, 1400);
}

function renderSettings(settings) {
  currentSettings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  if (currentSettings.maxDelayMs < currentSettings.minDelayMs) {
    currentSettings.maxDelayMs = currentSettings.minDelayMs;
  }
  minDelayInput.value = String(currentSettings.minDelayMs);
  maxDelayInput.value = String(currentSettings.maxDelayMs);
  minDelayVal.textContent = currentSettings.minDelayMs + ' ms';
  maxDelayVal.textContent = currentSettings.maxDelayMs + ' ms';
  pollSelect.value = String(currentSettings.pollIntervalMs);
  toastCheck.checked = Boolean(currentSettings.showOnPageBadge);
  soundCheck.checked = Boolean(currentSettings.playSoundCue);
  visibleCheck.checked = Boolean(currentSettings.onlyWhenTabVisible);
  recoverCheck.checked = Boolean(currentSettings.autoRecoverErrors);
  switchCheck.checked = Boolean(currentSettings.autoSwitchOffline);
  fallbackWrap.style.display = switchCheck.checked ? 'flex' : 'none';
  if (document.activeElement !== fallbackInput) {
    fallbackInput.value = String(currentSettings.fallbackChannels || '');
  }
  midnightCheck.checked = Boolean(currentSettings.resetAtMidnight);
}

function saveSettings(partial) {
  const next = { ...currentSettings, ...partial };
  if (next.maxDelayMs < next.minDelayMs) {
    next.maxDelayMs = next.minDelayMs;
  }
  renderSettings(next);
  chrome.storage.local.set({ chestclaimSettings: next }, () => flashSaved('Synced'));
}

function renderStats(raw) {
  const data = raw || {};
  cachedData = data;
  const enabled = data.chestclaimEnabled !== false;
  toggleBtn.textContent = enabled ? 'Active' : 'Paused';
  toggleBtn.classList.toggle('paused', !enabled);

  const statsMap = (data.chestclaimChannelStats && typeof data.chestclaimChannelStats === 'object')
    ? data.chestclaimChannelStats
    : {};

  const entries = Object.entries(statsMap).sort((a, b) => (b[1].lastTime || 0) - (a[1].lastTime || 0));
  const channelNames = entries.map(([name]) => name);

  if (activeTabChannel && !channelNames.includes(activeTabChannel)) {
    channelNames.unshift(activeTabChannel);
  }

  if (!selectedChannel || !channelNames.includes(selectedChannel)) {
    selectedChannel = activeTabChannel || data.chestclaimLastChannel || channelNames[0] || '';
  }

  channelSelect.innerHTML = '';
  if (channelNames.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No channels tracked yet';
    channelSelect.appendChild(opt);
    channelSelect.disabled = true;
  } else {
    channelSelect.disabled = false;
    channelNames.forEach((name) => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = '#' + name + (name === activeTabChannel ? ' (Current Tab)' : '');
      channelSelect.appendChild(opt);
    });
    channelSelect.value = selectedChannel;
  }

  const currentEntry = selectedChannel && statsMap[selectedChannel]
    ? statsMap[selectedChannel]
    : { count: 0, points: 0, lastTime: 0 };

  const subsMap = (data.chestclaimChannelSubs && typeof data.chestclaimChannelSubs === 'object')
    ? data.chestclaimChannelSubs
    : {};
  subTierSelect.disabled = !selectedChannel;
  subTierSelect.value = selectedChannel && subsMap[selectedChannel] ? subsMap[selectedChannel] : 'auto';

  const dailyCount = Number(currentEntry.count || 0);
  const dailyPoints = Number(currentEntry.points || 0);
  const totalCount = Math.max(Number(currentEntry.totalCount !== undefined ? currentEntry.totalCount : dailyCount), dailyCount);
  const totalPoints = Math.max(Number(currentEntry.totalPoints !== undefined ? currentEntry.totalPoints : dailyPoints), dailyPoints);
  countVal.textContent = String(dailyCount);
  pointsVal.textContent = dailyPoints.toLocaleString();
  totalCountVal.textContent = 'Total ' + totalCount.toLocaleString();
  totalPointsVal.textContent = 'Total ' + totalPoints.toLocaleString();

  updateTimerDisplay();

  channelCountMeta.textContent = entries.length + (entries.length === 1 ? ' channel' : ' channels');
  channelList.innerHTML = '';
  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'channel-empty';
    empty.textContent = 'No bonus chests claimed yet on any channel.';
    channelList.appendChild(empty);
  } else {
    entries.forEach(([name, info]) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'channel-row' + (name === selectedChannel ? ' active' : '');
      const left = document.createElement('span');
      left.textContent = '#' + name;
      const right = document.createElement('span');
      right.className = 'channel-right';
      const rowCount = Number(info.count || 0);
      const rowPoints = Number(info.points || 0);
      const rowTotalCount = Math.max(Number(info.totalCount !== undefined ? info.totalCount : rowCount), rowCount);
      const rowTotalPoints = Math.max(Number(info.totalPoints !== undefined ? info.totalPoints : rowPoints), rowPoints);
      const top = document.createElement('span');
      top.className = 'mono-muted';
      top.textContent = rowCount + ' (' + rowPoints.toLocaleString() + ' pts)';
      const sub = document.createElement('span');
      sub.className = 'total-sub';
      sub.textContent = 'Total: ' + rowTotalCount + ' (' + rowTotalPoints.toLocaleString() + ' pts)';
      right.appendChild(top);
      right.appendChild(sub);
      row.appendChild(left);
      row.appendChild(right);
      row.addEventListener('click', () => {
        selectedChannel = name;
        renderStats(cachedData);
      });
      channelList.appendChild(row);
    });
  }
}

function updateTimerDisplay() {
  const statsMap = (cachedData && cachedData.chestclaimChannelStats && typeof cachedData.chestclaimChannelStats === 'object')
    ? cachedData.chestclaimChannelStats
    : {};
  const currentEntry = selectedChannel && statsMap[selectedChannel]
    ? statsMap[selectedChannel]
    : { count: 0, points: 0, lastTime: 0 };

  const COOLDOWN_MS = 15 * 60 * 1000;
  const lastTime = Number(currentEntry.lastTime || 0);

  if (!selectedChannel || !lastTime) {
    nextClaimVal.textContent = 'Waiting for 1st chest';
    nextClaimVal.classList.remove('due');
    nextClaimBar.style.width = '0%';
    nextClaimBar.classList.remove('due');
  } else {
    const elapsed = Math.max(0, Date.now() - lastTime);
    const remaining = COOLDOWN_MS - elapsed;
    if (remaining <= 0) {
      nextClaimVal.textContent = 'Due anytime';
      nextClaimVal.classList.add('due');
      nextClaimBar.style.width = '100%';
      nextClaimBar.classList.add('due');
    } else {
      const totalSec = Math.ceil(remaining / 1000);
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      const pct = Math.min(100, Math.max(0, (elapsed / COOLDOWN_MS) * 100));
      nextClaimVal.textContent = String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
      nextClaimVal.classList.remove('due');
      nextClaimBar.style.width = pct.toFixed(1) + '%';
      nextClaimBar.classList.remove('due');
    }
  }

  if (selectedChannel && Number(currentEntry.count || 0) === 0 && currentEntry.midnightResetAt && Number(currentEntry.midnightResetAt) >= lastTime && currentEntry.dayKey === getLocalDayKey()) {
    lastMeta.textContent = '#' + selectedChannel + ' reset at midnight for the new day.';
  } else if (selectedChannel && lastTime) {
    const timeStr = new Date(lastTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const diffSec = Math.max(0, Math.round((Date.now() - lastTime) / 1000));
    const agoStr = diffSec < 60 ? diffSec + 's ago' : Math.round(diffSec / 60) + 'm ago';
    const lastPts = currentEntry.lastPoints ? ' (+' + currentEntry.lastPoints + ' pts)' : '';
    lastMeta.textContent = '#' + selectedChannel + ' claimed at ' + timeStr + lastPts + ' · ' + agoStr + '.';
  } else if (selectedChannel) {
    lastMeta.textContent = 'Watching #' + selectedChannel + ' for the next bonus chest.';
  } else {
    lastMeta.textContent = 'Open a twitch.tv stream to track per-channel chests.';
  }
}

function getLocalDayKey(ts) {
  const d = ts ? new Date(ts) : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function sweepMidnightStatsIfNeeded(raw) {
  const data = raw || {};
  const settings = { ...DEFAULT_SETTINGS, ...(data.chestclaimSettings || {}) };
  if (!settings.resetAtMidnight) return data;
  const nowTs = Date.now();
  const today = getLocalDayKey(nowTs);
  const src = data.chestclaimChannelStats && typeof data.chestclaimChannelStats === 'object'
    ? data.chestclaimChannelStats
    : {};
  const next = {};
  let changed = false;
  for (const [ch, entry] of Object.entries(src)) {
    if (!entry || typeof entry !== 'object') continue;
    const effectiveDay = entry.dayKey || (entry.lastTime ? getLocalDayKey(Number(entry.lastTime)) : '');
    const totalCount = Math.max(Number(entry.totalCount !== undefined ? entry.totalCount : entry.count || 0), Number(entry.count || 0));
    const totalPoints = Math.max(Number(entry.totalPoints !== undefined ? entry.totalPoints : entry.points || 0), Number(entry.points || 0));
    if (effectiveDay && effectiveDay !== today) {
      changed = true;
      next[ch] = {
        count: 0,
        points: 0,
        totalCount,
        totalPoints,
        lastTime: Number(entry.lastTime || 0),
        lastPoints: 0,
        detectedSub: entry.detectedSub || 'none',
        dayKey: today,
        midnightResetAt: nowTs,
      };
    } else if (!entry.dayKey && entry.lastTime) {
      changed = true;
      next[ch] = { ...entry, totalCount, totalPoints, dayKey: today };
    } else if (entry.totalCount === undefined || entry.totalPoints === undefined) {
      changed = true;
      next[ch] = { ...entry, totalCount, totalPoints };
    } else {
      next[ch] = entry;
    }
  }
  if (changed) {
    chrome.storage.local.set({ chestclaimChannelStats: next });
    return { ...data, chestclaimChannelStats: next };
  }
  return data;
}

const KEYS = [
  'chestclaimEnabled',
  'chestclaimChannelStats',
  'chestclaimChannelSubs',
  'chestclaimLastChannel',
  'chestclaimLastTime',
  'chestclaimSettings'
];

function refreshAll() {
  chrome.storage.local.get(KEYS, (raw) => {
    const data = sweepMidnightStatsIfNeeded(raw);
    renderStats(data);
    renderSettings(data.chestclaimSettings);
  });
}

if (chrome.tabs && chrome.tabs.query) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    activeTabChannel = parseChannelFromUrl(tab && tab.url);
    refreshAll();
  });
} else {
  refreshAll();
}

setInterval(() => {
  updateTimerDisplay();
}, 1000);

setInterval(() => {
  chrome.storage.local.get(KEYS, (raw) => {
    renderStats(sweepMidnightStatsIfNeeded(raw));
  });
}, 3000);

if (chrome.storage && chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes) => {
    if (!activeTabChannel && changes && changes.chestclaimLastChannel && changes.chestclaimLastChannel.newValue) {
      selectedChannel = changes.chestclaimLastChannel.newValue;
    }
    refreshAll();
  });
}

channelSelect.addEventListener('change', () => {
  selectedChannel = channelSelect.value;
  renderStats(cachedData);
});

subTierSelect.addEventListener('change', () => {
  if (!selectedChannel) return;
  const tier = subTierSelect.value || 'auto';
  chrome.storage.local.get(['chestclaimChannelSubs'], (res) => {
    const subs = { ...((res && res.chestclaimChannelSubs) || {}) };
    subs[selectedChannel] = tier;
    chrome.storage.local.set({ chestclaimChannelSubs: subs }, () => {
      cachedData.chestclaimChannelSubs = subs;
      flashSaved('Sub bonus saved');
    });
  });
});

restartTimerBtn.addEventListener('click', () => {
  if (!selectedChannel) return;
  chrome.storage.local.get(['chestclaimChannelStats'], (res) => {
    const stats = { ...(res.chestclaimChannelStats || {}) };
    const prev = stats[selectedChannel] || { count: 0, points: 0, lastTime: 0 };
    const now = Date.now();
    const prevCount = Number(prev.count || 0);
    const prevPoints = Number(prev.points || 0);
    stats[selectedChannel] = {
      count: prevCount,
      points: prevPoints,
      totalCount: Math.max(Number(prev.totalCount !== undefined ? prev.totalCount : prevCount), prevCount),
      totalPoints: Math.max(Number(prev.totalPoints !== undefined ? prev.totalPoints : prevPoints), prevPoints),
      lastTime: now,
      lastPoints: Number(prev.lastPoints || 0),
      detectedSub: prev.detectedSub || 'none',
      dayKey: prev.dayKey || getLocalDayKey(now),
    };
    chrome.storage.local.set(
      {
        chestclaimChannelStats: stats,
        chestclaimLastChannel: selectedChannel,
        chestclaimLastTime: now,
      },
      () => {
        refreshAll();
        flashSaved('Timer reset');
      }
    );
  });
});

toggleBtn.addEventListener('click', () => {
  chrome.storage.local.get(['chestclaimEnabled'], (res) => {
    const next = res.chestclaimEnabled === false;
    chrome.storage.local.set({ chestclaimEnabled: next }, () => {
      chrome.storage.local.get(KEYS, renderStats);
    });
  });
});

minDelayInput.addEventListener('input', () => {
  const minD = Number(minDelayInput.value);
  const maxD = Math.max(minD, Number(maxDelayInput.value));
  saveSettings({ minDelayMs: minD, maxDelayMs: maxD });
});

maxDelayInput.addEventListener('input', () => {
  const maxD = Number(maxDelayInput.value);
  const minD = Math.min(Number(minDelayInput.value), maxD);
  saveSettings({ minDelayMs: minD, maxDelayMs: maxD });
});

pollSelect.addEventListener('change', () => {
  saveSettings({ pollIntervalMs: Number(pollSelect.value) });
});

toastCheck.addEventListener('change', () => {
  saveSettings({ showOnPageBadge: toastCheck.checked });
});

soundCheck.addEventListener('change', () => {
  saveSettings({ playSoundCue: soundCheck.checked });
});

visibleCheck.addEventListener('change', () => {
  saveSettings({ onlyWhenTabVisible: visibleCheck.checked });
});

recoverCheck.addEventListener('change', () => {
  saveSettings({ autoRecoverErrors: recoverCheck.checked });
});

switchCheck.addEventListener('change', () => {
  saveSettings({ autoSwitchOffline: switchCheck.checked });
});

fallbackInput.addEventListener('input', () => {
  clearTimeout(fallbackTimer);
  fallbackTimer = setTimeout(() => {
    saveSettings({ fallbackChannels: fallbackInput.value });
  }, 350);
});

midnightCheck.addEventListener('change', () => {
  saveSettings({ resetAtMidnight: midnightCheck.checked });
});

resetChannelBtn.addEventListener('click', () => {
  if (!selectedChannel) return;
  chrome.storage.local.get(['chestclaimChannelStats'], (res) => {
    const stats = { ...(res.chestclaimChannelStats || {}) };
    delete stats[selectedChannel];
    chrome.storage.local.set({ chestclaimChannelStats: stats }, () => {
      chrome.storage.local.get(KEYS, renderStats);
      flashSaved('Channel cleared');
    });
  });
});

resetAllBtn.addEventListener('click', () => {
  chrome.storage.local.set(
    { chestclaimChannelStats: {}, chestclaimLastChannel: '', chestclaimLastTime: 0 },
    () => {
      selectedChannel = activeTabChannel || '';
      chrome.storage.local.get(KEYS, renderStats);
      flashSaved('All cleared');
    }
  );
});

resetSettingsBtn.addEventListener('click', () => {
  renderSettings(DEFAULT_SETTINGS);
  chrome.storage.local.set({ chestclaimSettings: DEFAULT_SETTINGS }, () => flashSaved('Synced'));
});`;

  const readme = `ChestClaim - Chrome / Edge / Brave Extension Installation
==========================================================

1. Extract this .zip file into a folder.
2. Open chrome://extensions (or edge://extensions) in your browser.
3. Enable "Developer mode" in the top-right corner.
4. Click "Load unpacked" and select the folder that directly contains manifest.json.
5. Open or refresh any Twitch stream — ChestClaim will automatically click the
   green Bonus Chest button under chat whenever it appears!

You can click the ChestClaim icon in your browser toolbar anytime to toggle
Active/Paused, view claimed chests, or adjust delays and notifications live.

Initial Configured Defaults:
- Reaction Jitter: ${config.minDelayMs}ms - ${config.maxDelayMs}ms
- Fallback Interval: ${config.pollIntervalMs}ms
- Only when tab visible: ${config.onlyWhenTabVisible}
- On-page toast counter: ${config.showOnPageBadge}
- Sound cue: ${config.playSoundCue}
- Stream error auto-recovery: ${config.autoRecoverErrors}
- Auto-follow raids & switch offline: ${config.autoSwitchOffline}
- Reset chest count at midnight: ${config.resetAtMidnight}
`;

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('background.js', backgroundJs);
  zip.file('content.js', generateCoreScript(config, 'extension'));
  zip.file('popup.html', popupHtml);
  zip.file('popup.css', popupCss);
  zip.file('popup.js', popupJs);
  zip.file('README.txt', readme);

  zip.file('icons/icon16.png', createExtensionIconBase64(16), { base64: true });
  zip.file('icons/icon48.png', createExtensionIconBase64(48), { base64: true });
  zip.file('icons/icon128.png', createExtensionIconBase64(128), { base64: true });

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/zip',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
