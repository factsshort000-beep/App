import type { AdGateStatus } from '../types/vpn';

export interface RewardedAdOutcome {
  available: boolean;
  rewardEarned: boolean;
  status: AdGateStatus;
  rewardToken?: string;
  message: string;
}

export interface InterstitialAdOutcome {
  shown: boolean;
  status: AdGateStatus;
  message: string;
}

interface NativeBridgeWindow extends Window {
  AndroidAdMobBridge?: {
    showRewardedForConnect: (callbackId: string) => void;
    showInterstitialWithCooldown: (callbackId: string) => void;
    startWireGuardTunnel?: (wgConfText: string) => void;
    stopWireGuardTunnel?: () => void;
  };
  webkit?: {
    messageHandlers?: {
      adMobBridge?: {
        postMessage: (payload: Record<string, unknown>) => void;
      };
    };
  };
  Capacitor?: {
    Plugins?: {
      AdMob?: {
        prepareRewardVideoAd: (opts: { adId: string; isTesting: false }) => Promise<void>;
        showRewardVideoAd: () => Promise<{ type: string; amount: number }>;
        prepareInterstitial: (opts: { adId: string; isTesting: false }) => Promise<void>;
        showInterstitial: () => Promise<void>;
      };
    };
  };
  __resolveAdMobCallback?: (callbackId: string, result: unknown) => void;
}

const pendingCallbacks = new Map<string, (result: unknown) => void>();

if (typeof window !== 'undefined') {
  const win = window as NativeBridgeWindow;
  win.__resolveAdMobCallback = (callbackId: string, result: unknown) => {
    const resolver = pendingCallbacks.get(callbackId);
    if (resolver) {
      pendingCallbacks.delete(callbackId);
      resolver(result);
    }
  };
}

export function detectNativeAdMobRuntime(): 'android_webview' | 'ios_wkwebview' | 'capacitor' | 'browser_sandbox' {
  if (typeof window === 'undefined') return 'browser_sandbox';
  const win = window as NativeBridgeWindow;
  if (win.AndroidAdMobBridge) return 'android_webview';
  if (win.webkit?.messageHandlers?.adMobBridge) return 'ios_wkwebview';
  if (win.Capacitor?.Plugins?.AdMob) return 'capacitor';
  return 'browser_sandbox';
}

export async function runStrictRewardedAdGate(rewardedAdUnitId: string): Promise<RewardedAdOutcome> {
  const runtime = detectNativeAdMobRuntime();
  const win = window as NativeBridgeWindow;

  if (runtime === 'android_webview' && win.AndroidAdMobBridge) {
    return new Promise((resolve) => {
      const cbId = `rw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const timeout = window.setTimeout(() => {
        pendingCallbacks.delete(cbId);
        resolve({
          available: false,
          rewardEarned: false,
          status: 'unavailable',
          message: 'Rewarded ad timed out. Please try again to connect.',
        });
      }, 65000);

      pendingCallbacks.set(cbId, (raw) => {
        window.clearTimeout(timeout);
        const res = raw as { available?: boolean; rewardEarned?: boolean; status?: AdGateStatus; token?: string };
        if (res.rewardEarned) {
          resolve({
            available: true,
            rewardEarned: true,
            status: 'rewarded',
            rewardToken: res.token || `native_rw_${Date.now()}`,
            message: 'Reward verified. Starting encrypted WireGuard tunnel.',
          });
        } else if (res.available) {
          resolve({
            available: true,
            rewardEarned: false,
            status: 'dismissed_no_reward',
            message: 'Please finish watching the rewarded ad to connect VPN.',
          });
        } else {
          resolve({
            available: false,
            rewardEarned: false,
            status: 'unavailable',
            message: 'Rewarded ad is currently unavailable. Please try again in a moment.',
          });
        }
      });

      win.AndroidAdMobBridge!.showRewardedForConnect(cbId);
    });
  }

  if (runtime === 'capacitor' && win.Capacitor?.Plugins?.AdMob) {
    try {
      await win.Capacitor.Plugins.AdMob.prepareRewardVideoAd({
        adId: rewardedAdUnitId,
        isTesting: false,
      });
      const reward = await win.Capacitor.Plugins.AdMob.showRewardVideoAd();
      if (reward && Number(reward.amount) > 0) {
        return {
          available: true,
          rewardEarned: true,
          status: 'rewarded',
          rewardToken: `cap_rw_${Date.now()}`,
          message: 'Reward verified. Starting encrypted WireGuard tunnel.',
        };
      }
      return {
        available: true,
        rewardEarned: false,
        status: 'dismissed_no_reward',
        message: 'Please finish watching the rewarded ad to connect VPN.',
      };
    } catch {
      return {
        available: false,
        rewardEarned: false,
        status: 'unavailable',
        message: 'Rewarded ad is currently unavailable. Please try again in a moment.',
      };
    }
  }

  // Standard web browser: Live AdMob rewarded verification runs inside the Android native SDK
  return {
    available: false,
    rewardEarned: false,
    status: 'unavailable',
    message:
      'Rewarded ad could not load in browser preview. Please run the Android app to verify the rewarded ad and connect VPN.',
  };
}

export async function triggerControlledInterstitial(
  interstitialAdUnitId: string,
  cooldownSec: number,
  lastShownAtMs: number
): Promise<InterstitialAdOutcome> {
  const now = Date.now();
  const elapsedSec = Math.floor((now - lastShownAtMs) / 1000);
  if (lastShownAtMs > 0 && elapsedSec < cooldownSec) {
    return {
      shown: false,
      status: 'skipped_cooldown',
      message: 'Interstitial cooldown active.',
    };
  }

  const runtime = detectNativeAdMobRuntime();
  const win = window as NativeBridgeWindow;

  if (runtime === 'android_webview' && win.AndroidAdMobBridge) {
    return new Promise((resolve) => {
      const cbId = `int_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      pendingCallbacks.set(cbId, (raw) => {
        const res = raw as { shown?: boolean; status?: AdGateStatus };
        resolve({
          shown: Boolean(res.shown),
          status: res.status || (res.shown ? 'idle' : 'unavailable'),
          message: res.shown ? 'Interstitial shown.' : 'Interstitial unavailable.',
        });
      });
      win.AndroidAdMobBridge!.showInterstitialWithCooldown(cbId);
    });
  }

  if (runtime === 'capacitor' && win.Capacitor?.Plugins?.AdMob) {
    try {
      await win.Capacitor.Plugins.AdMob.prepareInterstitial({
        adId: interstitialAdUnitId,
        isTesting: false,
      });
      await win.Capacitor.Plugins.AdMob.showInterstitial();
      return { shown: true, status: 'idle', message: 'Interstitial shown.' };
    } catch {
      return { shown: false, status: 'unavailable', message: 'Interstitial unavailable.' };
    }
  }

  return {
    shown: false,
    status: 'unavailable',
    message: 'Interstitial requires Android native SDK.',
  };
}

export function startNativeVpnTunnel(wgConfText: string): boolean {
  const win = window as NativeBridgeWindow;
  if (win.AndroidAdMobBridge?.startWireGuardTunnel) {
    win.AndroidAdMobBridge.startWireGuardTunnel(wgConfText);
    return true;
  }
  return false;
}

export function stopNativeVpnTunnel(): void {
  const win = window as NativeBridgeWindow;
  win.AndroidAdMobBridge?.stopWireGuardTunnel?.();
}
