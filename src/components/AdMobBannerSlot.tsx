import React from 'react';
import { detectNativeAdMobRuntime } from '../services/admobBridge';
import type { AdMobConfig } from '../types/vpn';

interface AdMobBannerSlotProps {
  admob: AdMobConfig;
}

export const AdMobBannerSlot: React.FC<AdMobBannerSlotProps> = ({ admob }) => {
  if (!admob.enabled) return null;

  // Inside Android APK, MainActivity renders the live native AdMob banner at the bottom
  if (detectNativeAdMobRuntime() === 'android_webview') {
    return null;
  }

  return (
    <aside
      aria-label="Sponsored Banner Slot"
      data-ad-slot="banner"
      className="surface-3d w-full rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-[11px] font-bold text-slate-400 shrink-0">
          AD
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-700 truncate">
            Sponsored Banner Slot
          </p>
          <p className="text-[11px] text-slate-400 truncate">
            Adaptive mobile banner placement
          </p>
        </div>
      </div>
      <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap shrink-0">
        Sponsored
      </span>
    </aside>
  );
};
