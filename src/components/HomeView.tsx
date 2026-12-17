import React from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Lock,
  Power,
  ShieldCheck,
  ShieldOff,
  Split,
  Wifi,
  Zap,
} from 'lucide-react';
import type {
  AdGateStatus,
  TunnelSettings,
  VpnNode,
  VpnProtocol,
  WhiteLabelConfig,
} from '../types/vpn';
import { AdMobBannerSlot } from './AdMobBannerSlot';

interface HomeViewProps {
  brand: WhiteLabelConfig;
  selectedNode: VpnNode | null;
  connectionState: 'disconnected' | 'connecting' | 'connected';
  elapsedSeconds: number;
  rxMbps: number;
  txMbps: number;
  tunnelIp: string;
  settings: TunnelSettings;
  adGateStatus: AdGateStatus;
  adGateMessage: string | null;
  onToggleConnect: () => void;
  onConnectFastest: () => void;
  onOpenServers: () => void;
  onSelectProtocol: (protocol: VpnProtocol) => void;
  onUpdateSettings: (patch: Partial<TunnelSettings>) => void;
}

const PROTOCOL_OPTIONS: Array<{ id: VpnProtocol; label: string; cipher: string }> = [
  { id: 'WireGuard', label: 'WireGuard', cipher: 'ChaCha20-Poly1305' },
  { id: 'Xray-VLESS', label: 'Xray-VLESS', cipher: 'REALITY TLS 1.3' },
  { id: 'OpenVPN', label: 'OpenVPN', cipher: 'AES-256-GCM' },
];

const BYPASS_APP_PRESETS = [
  { id: 'com.google.android.apps.nbu.paisa.user', label: 'UPI & Banking' },
  { id: 'com.whatsapp', label: 'WhatsApp' },
  { id: 'com.spotify.music', label: 'Local Media' },
  { id: 'us.zoom.videomeetings', label: 'Work Calls' },
];

function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export const HomeView: React.FC<HomeViewProps> = ({
  brand,
  selectedNode,
  connectionState,
  elapsedSeconds,
  rxMbps,
  txMbps,
  tunnelIp,
  settings,
  adGateStatus,
  adGateMessage,
  onToggleConnect,
  onConnectFastest,
  onOpenServers,
  onSelectProtocol,
  onUpdateSettings,
}) => {
  const isConnected = connectionState === 'connected';
  const isConnecting = connectionState === 'connecting';
  const isCheckingAd = adGateStatus === 'loading' || adGateStatus === 'showing';
  const activeProto =
    PROTOCOL_OPTIONS.find((p) => p.id === settings.preferredProtocol) || PROTOCOL_OPTIONS[0];

  const toggleBypassApp = (packageId: string) => {
    const exists = settings.splitTunnelApps.includes(packageId);
    const next = exists
      ? settings.splitTunnelApps.filter((id) => id !== packageId)
      : [...settings.splitTunnelApps, packageId];
    onUpdateSettings({ splitTunnelApps: next });
  };

  return (
    <div className="space-y-4 pb-40 lg:pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Column: Primary Pure-White 3D Tunnel Card + Protocol Switcher */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <section className="surface-3d rounded-3xl p-6 sm:p-7 flex-1 flex flex-col justify-between">
            <div>
              {/* Shield Emblem + Live Connection State */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div
                    className={`w-14 h-14 rounded-2xl flex items-center justify-center transition-all duration-200 ${
                      isConnected
                        ? 'bg-emerald-50 text-emerald-600 border border-emerald-200 shadow-sm'
                        : 'bg-sky-50 text-sky-600 border border-sky-100 shadow-sm'
                    }`}
                  >
                    {isConnected ? (
                      <ShieldCheck className="w-7 h-7" />
                    ) : (
                      <ShieldOff className="w-7 h-7 text-slate-400" />
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      {activeProto.label} · {activeProto.cipher}
                    </p>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                      {isConnected
                        ? 'Protected'
                        : isConnecting
                          ? 'Connecting...'
                          : isCheckingAd
                            ? 'Loading Ad...'
                            : 'Not Connected'}
                    </h1>
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-xs text-slate-400 block">Duration</span>
                  <span className="font-mono tabular-nums text-2xl font-bold text-slate-900">
                    {formatDuration(elapsedSeconds)}
                  </span>
                </div>
              </div>

              {/* Live Speeds & Assigned Tunnel IP */}
              <div className="mt-6 grid grid-cols-3 gap-3 rounded-2xl bg-slate-50/80 border border-slate-100 p-4">
                <div>
                  <div className="flex items-center gap-1 text-xs text-slate-500">
                    <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Download</span>
                  </div>
                  <p className="mt-1 font-mono tabular-nums text-lg font-bold text-slate-900">
                    {isConnected ? rxMbps.toFixed(1) : '0.0'}{' '}
                    <span className="text-[11px] font-normal text-slate-500">Mbps</span>
                  </p>
                </div>

                <div>
                  <div className="flex items-center gap-1 text-xs text-slate-500">
                    <ArrowUp className="w-3.5 h-3.5 text-sky-600" />
                    <span>Upload</span>
                  </div>
                  <p className="mt-1 font-mono tabular-nums text-lg font-bold text-slate-900">
                    {isConnected ? txMbps.toFixed(1) : '0.0'}{' '}
                    <span className="text-[11px] font-normal text-slate-500">Mbps</span>
                  </p>
                </div>

                <div>
                  <div className="flex items-center gap-1 text-xs text-slate-500">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Tunnel IP</span>
                  </div>
                  <p className="mt-1 font-mono tabular-nums text-sm sm:text-base font-semibold text-slate-900 truncate">
                    {isConnected ? tunnelIp : '—'}
                  </p>
                </div>
              </div>

              {/* Rewarded Ad Gate Status */}
              {adGateMessage && (
                <div
                  role="status"
                  className={`mt-4 rounded-2xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
                    adGateStatus === 'rewarded'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{adGateMessage}</span>
                </div>
              )}
            </div>

            {/* Desktop 3D Primary Connect CTA */}
            <div className="hidden lg:block mt-6 pt-5 border-t border-slate-100">
              <button
                type="button"
                onClick={onToggleConnect}
                disabled={isConnecting || isCheckingAd || !selectedNode}
                className={`w-full h-14 rounded-2xl text-base font-bold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 ${
                  isConnected ? 'btn-3d-danger' : 'btn-3d-primary'
                }`}
              >
                <Power className="w-5 h-5" />
                <span>
                  {isConnected
                    ? 'Disconnect'
                    : isConnecting
                      ? 'Establishing Tunnel...'
                      : isCheckingAd
                        ? 'Verifying Rewarded Ad...'
                        : 'Connect'}
                </span>
              </button>
            </div>
          </section>

          {/* Protocol Switcher 3D Card */}
          <section className="surface-3d rounded-3xl p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-xs font-semibold text-slate-700">Tunnel Protocol</p>
              <span className="text-[11px] font-mono text-slate-500">{activeProto.cipher}</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {PROTOCOL_OPTIONS.map((proto) => {
                const active = settings.preferredProtocol === proto.id;
                return (
                  <button
                    key={proto.id}
                    type="button"
                    onClick={() => onSelectProtocol(proto.id)}
                    className={`h-11 rounded-xl text-xs font-bold px-2 transition-all cursor-pointer whitespace-nowrap ${
                      active ? 'btn-3d-primary' : 'btn-3d-white text-slate-700'
                    }`}
                  >
                    {proto.label}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Column: Selected Server + Protection & Split Tunneling */}
        <section className="lg:col-span-5 flex flex-col justify-between gap-4">
          {/* Selected Server 3D Card */}
          <div className="surface-3d rounded-3xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-3">
              <span className="font-medium">Selected Server</span>
              <button
                type="button"
                onClick={onConnectFastest}
                className="inline-flex items-center gap-1 font-semibold text-sky-600 hover:text-sky-700 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Fastest Auto-Select</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenServers}
              className="btn-3d-white w-full rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer min-h-[60px]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center font-mono text-xs font-bold text-slate-800 shrink-0">
                  {selectedNode?.countryCode ?? 'IN'}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {selectedNode ? `${selectedNode.city}, ${selectedNode.country}` : 'Select Server'}
                  </p>
                  <p className="text-xs font-mono tabular-nums text-slate-500 truncate">
                    {selectedNode
                      ? `${selectedNode.latencyMs} ms · ${selectedNode.loadPercent}% load · ${selectedNode.protocol}`
                      : 'Tap to browse servers'}
                  </p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          </div>

          {/* Protection, Auto-Connect & Split Tunneling (Pure White 3D Card) */}
          <div className="surface-3d rounded-3xl p-5 divide-y divide-slate-100">
            <div className="pb-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">Kill Switch</p>
                <p className="text-xs text-slate-500">Block traffic if VPN drops</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.killSwitch}
                onClick={() => onUpdateSettings({ killSwitch: !settings.killSwitch })}
                className={`w-12 h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                  settings.killSwitch ? 'bg-sky-600' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.killSwitch ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">DNS &amp; IPv6 Leak Guard</p>
                <p className="text-xs text-slate-500">Strict encrypted DNS routing</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.dnsLeakProtection && settings.ipv6LeakProtection}
                onClick={() => {
                  const next = !(settings.dnsLeakProtection && settings.ipv6LeakProtection);
                  onUpdateSettings({ dnsLeakProtection: next, ipv6LeakProtection: next });
                }}
                className={`w-12 h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                  settings.dnsLeakProtection && settings.ipv6LeakProtection
                    ? 'bg-sky-600'
                    : 'bg-slate-200'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.dnsLeakProtection && settings.ipv6LeakProtection
                      ? 'translate-x-5'
                      : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Wifi className="w-4 h-4 text-sky-600 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">Auto-Connect Wi-Fi</p>
                  <p className="text-xs text-slate-500">Protect untrusted public Wi-Fi</p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoConnect}
                onClick={() => onUpdateSettings({ autoConnect: !settings.autoConnect })}
                className={`w-12 h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                  settings.autoConnect ? 'bg-sky-600' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.autoConnect ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="pt-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Split className="w-4 h-4 text-sky-600 shrink-0" />
                  <p className="text-sm font-semibold text-slate-900">Split Tunneling</p>
                </div>
                <span className="text-[11px] font-medium text-slate-500">
                  {settings.splitTunnelMode === 'off'
                    ? 'All traffic'
                    : settings.splitTunnelMode === 'bypass_local'
                      ? 'LAN bypassed'
                      : `${settings.splitTunnelApps.length} apps excluded`}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'off', label: 'Full Tunnel' },
                    { id: 'bypass_local', label: 'Bypass LAN' },
                    { id: 'custom', label: 'App Routing' },
                  ] as const
                ).map((mode) => {
                  const active = settings.splitTunnelMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onUpdateSettings({ splitTunnelMode: mode.id })}
                      className={`h-9 rounded-xl text-[11px] font-bold px-2 transition-all cursor-pointer whitespace-nowrap ${
                        active ? 'btn-3d-primary' : 'btn-3d-white text-slate-700'
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              {settings.splitTunnelMode === 'bypass_local' && (
                <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
                  Local LAN devices (192.168.x.x, printers, smart TVs) connect directly without VPN.
                </p>
              )}

              {settings.splitTunnelMode === 'custom' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {BYPASS_APP_PRESETS.map((appItem) => {
                    const excluded = settings.splitTunnelApps.includes(appItem.id);
                    return (
                      <button
                        key={appItem.id}
                        type="button"
                        onClick={() => toggleBypassApp(appItem.id)}
                        className={`h-9 rounded-xl px-2.5 text-[11px] font-semibold border transition-all cursor-pointer text-left truncate ${
                          excluded
                            ? 'bg-sky-50 border-sky-300 text-sky-800 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {excluded ? 'Bypass: ' : 'Route: '}
                        {appItem.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Non-Intrusive Sponsored Banner Slot */}
      <AdMobBannerSlot admob={brand.admob} />

      {/* Mobile Bottom Thumb-Zone Raised 3D Connect / Disconnect Button */}
      <div className="lg:hidden fixed bottom-16 left-0 right-0 z-30 px-4 pb-3 pt-2 bg-gradient-to-t from-white via-white/95 to-transparent">
        <button
          type="button"
          onClick={onToggleConnect}
          disabled={isConnecting || isCheckingAd || !selectedNode}
          className={`w-full h-14 rounded-2xl text-base font-bold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 ${
            isConnected ? 'btn-3d-danger' : 'btn-3d-primary'
          }`}
        >
          <Power className="w-5 h-5" />
          <span>
            {isConnected
              ? 'Disconnect'
              : isConnecting
                ? 'Establishing Tunnel...'
                : isCheckingAd
                  ? 'Verifying Rewarded Ad...'
                  : 'Connect'}
          </span>
        </button>
      </div>
    </div>
  );
};
