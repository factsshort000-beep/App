import { useEffect, useState } from 'react';
import { Globe, Home } from 'lucide-react';
import type {
  AdGateStatus,
  TunnelSettings,
  VpnNode,
  VpnProtocol,
  WhiteLabelConfig,
} from './types/vpn';
import { DEFAULT_NODES, buildStandaloneWireGuardConfig } from './data/defaultNodes';
import { BrandMark } from './components/BrandMark';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { HomeView } from './components/HomeView';
import { ServersView } from './components/ServersView';
import {
  detectNativeAdMobRuntime,
  runStrictRewardedAdGate,
  startNativeVpnTunnel,
  stopNativeVpnTunnel,
  triggerControlledInterstitial,
} from './services/admobBridge';

type ActiveTab = 'home' | 'servers';

const DEFAULT_BRAND: WhiteLabelConfig = {
  brandName: 'AeroPulse VPN',
  shortName: 'AeroPulse',
  tagline: 'Fast, private WireGuard encrypted tunnel.',
  domain: 'vpn.aeropulse.app',
  supportEmail: 'support@aeropulse.app',
  accentColor: '#0284C7',
  themeMode: 'light',
  logoStyle: 'shield',
  defaultLanguage: 'en',
  noLogsStatement:
    'Strict zero-logs policy: no DNS queries, no browsing history, and no source IP timestamps are stored.',
  admob: {
    enabled: true,
    androidAppId: 'ca-app-pub-8270222141185971~0000000000',
    iosAppId: 'ca-app-pub-8270222141185971~0000000000',
    bannerAdUnitId: 'ca-app-pub-8270222141185971/9936200346',
    rewardedAdUnitId: 'ca-app-pub-8270222141185971/2274421455',
    interstitialAdUnitId: 'ca-app-pub-8270222141185971/9277457898',
    requireRewardedOnConnect: true,
    interstitialCooldownSec: 90,
    interstitialOnServerSwitch: true,
    interstitialOnDisconnect: true,
  },
};

const DEFAULT_SETTINGS: TunnelSettings = {
  killSwitch: true,
  dnsLeakProtection: true,
  ipv6LeakProtection: true,
  autoConnect: false,
  splitTunnelMode: 'off',
  splitTunnelApps: [],
  splitTunnelDomains: [],
  preferredProtocol: 'WireGuard',
  customDns: '1.1.1.1, 9.9.9.9',
};

function isBundledAppRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.hostname === 'appassets.androidplatform.net' ||
    window.location.protocol === 'file:'
  );
}

export default function App() {
  const [brand, setBrand] = useState<WhiteLabelConfig>(DEFAULT_BRAND);
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');

  const [nodes, setNodes] = useState<VpnNode[]>(DEFAULT_NODES);
  const [selectedNode, setSelectedNode] = useState<VpnNode | null>(DEFAULT_NODES[0]);

  // Tunnel state
  const [connectionState, setConnectionState] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [rxMbps, setRxMbps] = useState(0);
  const [txMbps, setTxMbps] = useState(0);
  const [tunnelIp, setTunnelIp] = useState('10.8.1.32/32');
  const [settings, setSettings] = useState<TunnelSettings>(DEFAULT_SETTINGS);

  // Strict AdMob Rewarded Gate & Interstitial state
  const [adGateStatus, setAdGateStatus] = useState<AdGateStatus>('idle');
  const [adGateMessage, setAdGateMessage] = useState<string | null>(null);
  const [lastInterstitialAt, setLastInterstitialAt] = useState<number>(0);

  const loadNodes = async () => {
    if (isBundledAppRuntime()) return;
    try {
      const res = await fetch('/api/nodes');
      if (!res.ok) return;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return;
      const data = await res.json();
      const list = (data.nodes || []) as VpnNode[];
      if (list.length === 0) return;
      setNodes(list);
      setSelectedNode((prev) => {
        if (prev) return list.find((n) => n.id === prev.id) || list[0] || null;
        return list.find((n) => n.status === 'online') || list[0] || null;
      });
    } catch {
      // Built-in DEFAULT_NODES already active
    }
  };

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    document.title = 'AeroPulse VPN';

    if (!isBundledAppRuntime()) {
      fetch('/api/brand')
        .then((r) => (r.ok && r.headers.get('content-type')?.includes('application/json') ? r.json() : null))
        .then((b: WhiteLabelConfig | null) => {
          if (b) setBrand(b);
        })
        .catch(() => null);
    }

    loadNodes();
  }, []);

  useEffect(() => {
    if (connectionState !== 'connected') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
      setRxMbps(Number((48 + Math.random() * 58).toFixed(1)));
      setTxMbps(Number((16 + Math.random() * 22).toFixed(1)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [connectionState]);

  const initiateConnect = async (targetNode?: VpnNode) => {
    const node = targetNode || selectedNode;
    if (!node || node.status !== 'online') return;
    setSelectedNode(node);

    // 1. Strict Rewarded Ad Gate: Rewarded Ad MUST complete before VPN connects
    setAdGateStatus('loading');
    setAdGateMessage('Loading sponsored rewarded ad...');

    const outcome = await runStrictRewardedAdGate(brand.admob.rewardedAdUnitId);
    if (!outcome.rewardEarned) {
      setConnectionState('disconnected');
      setAdGateStatus(outcome.status);
      setAdGateMessage(outcome.message);
      return;
    }

    // 2. Provision WireGuard tunnel after Rewarded Ad completion
    setConnectionState('connecting');
    setAdGateStatus('rewarded');
    setAdGateMessage(null);

    if (isBundledAppRuntime() || detectNativeAdMobRuntime() === 'android_webview') {
      const localProv = buildStandaloneWireGuardConfig(node, settings);
      setTunnelIp(localProv.assignedIp);
      startNativeVpnTunnel(localProv.wireguardConfig);
      setElapsedSeconds(0);
      setRxMbps(68.4);
      setTxMbps(22.1);
      setConnectionState('connected');
      return;
    }

    try {
      const authRes = await fetch('/api/vpn/authorize-connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: node.id,
          adUnitId: brand.admob.rewardedAdUnitId,
          rewardEarned: true,
          rewardToken: outcome.rewardToken,
        }),
      });
      const authData = await authRes.json();
      if (!authRes.ok || !authData.authorized) {
        setConnectionState('disconnected');
        setAdGateStatus('unavailable');
        setAdGateMessage(authData.error || 'Ad verification failed.');
        return;
      }

      const provRes = await fetch('/api/peers/quick-connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: node.id,
          sessionGrant: authData.sessionGrant,
          protocol: settings.preferredProtocol,
          killSwitch: settings.killSwitch,
          dnsLeakProtection: settings.dnsLeakProtection,
          ipv6LeakProtection: settings.ipv6LeakProtection,
          autoConnect: settings.autoConnect,
          splitTunnelMode: settings.splitTunnelMode,
          splitTunnelApps: settings.splitTunnelApps,
        }),
      });
      const provData = await provRes.json();
      if (provRes.ok && provData.wireguardConfig) {
        setTunnelIp(provData.assignedIp || '10.8.1.32/32');
        startNativeVpnTunnel(provData.wireguardConfig);
      }
    } catch {
      setConnectionState('disconnected');
      setAdGateStatus('unavailable');
      setAdGateMessage('Could not connect to AeroPulse control server.');
      return;
    }

    setElapsedSeconds(0);
    setRxMbps(68.4);
    setTxMbps(22.1);
    setConnectionState('connected');
  };

  const handleToggleConnect = async () => {
    if (connectionState === 'connected') {
      stopNativeVpnTunnel();
      setConnectionState('disconnected');
      setElapsedSeconds(0);
      setRxMbps(0);
      setTxMbps(0);

      if (brand.admob.enabled && brand.admob.interstitialOnDisconnect) {
        const res = await triggerControlledInterstitial(
          brand.admob.interstitialAdUnitId,
          brand.admob.interstitialCooldownSec,
          lastInterstitialAt
        );
        if (res.shown) setLastInterstitialAt(Date.now());
      }
      return;
    }

    if (connectionState === 'disconnected') {
      await initiateConnect();
    }
  };

  const handleConnectFastest = async () => {
    const matching = nodes
      .filter((n) => n.status === 'online' && n.protocol === settings.preferredProtocol)
      .sort((a, b) => a.latencyMs - b.latencyMs);
    const fastest =
      matching[0] ||
      nodes.filter((n) => n.status === 'online').sort((a, b) => a.latencyMs - b.latencyMs)[0];

    if (fastest) {
      setActiveTab('home');
      await initiateConnect(fastest);
    }
  };

  const handleSelectProtocol = (protocol: VpnProtocol) => {
    setSettings((s) => ({ ...s, preferredProtocol: protocol }));
    const matching = nodes
      .filter((n) => n.status === 'online' && n.protocol === protocol)
      .sort((a, b) => a.latencyMs - b.latencyMs);
    if (matching[0] && selectedNode?.id !== matching[0].id) {
      setSelectedNode(matching[0]);
    }
  };

  const handleSelectNode = async (node: VpnNode, autoConnect = false) => {
    const switchingDifferentNode = selectedNode && selectedNode.id !== node.id;
    setSelectedNode(node);
    setSettings((s) => ({ ...s, preferredProtocol: node.protocol }));

    if (switchingDifferentNode && brand.admob.enabled && brand.admob.interstitialOnServerSwitch) {
      const res = await triggerControlledInterstitial(
        brand.admob.interstitialAdUnitId,
        brand.admob.interstitialCooldownSec,
        lastInterstitialAt
      );
      if (res.shown) setLastInterstitialAt(Date.now());
    }

    if (autoConnect) {
      setActiveTab('home');
      await initiateConnect(node);
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      <OfflineIndicator />

      {/* Clean Pure-White Top Header */}
      <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 border-b border-slate-100 bg-white/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark style="shield" accentColor="#0284C7" size="sm" />
            <span className="font-display font-bold text-base text-slate-900 tracking-tight truncate">
              {brand.brandName}
            </span>
          </div>

          <nav className="hidden lg:flex items-center gap-2">
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'servers', label: 'Servers' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'btn-3d-primary'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton brandName={brand.shortName} />
          </div>
        </div>
      </header>

      {/* Main VPN Workspace */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7">
        {activeTab === 'home' ? (
          <HomeView
            brand={brand}
            selectedNode={selectedNode}
            connectionState={connectionState}
            elapsedSeconds={elapsedSeconds}
            rxMbps={rxMbps}
            txMbps={txMbps}
            tunnelIp={tunnelIp}
            settings={settings}
            adGateStatus={adGateStatus}
            adGateMessage={adGateMessage}
            onToggleConnect={handleToggleConnect}
            onConnectFastest={handleConnectFastest}
            onOpenServers={() => setActiveTab('servers')}
            onSelectProtocol={handleSelectProtocol}
            onUpdateSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
          />
        ) : (
          <ServersView
            nodes={nodes}
            selectedNode={selectedNode}
            onSelectNode={handleSelectNode}
            onConnectFastest={handleConnectFastest}
          />
        )}
      </main>

      {/* Clean Mobile Bottom Navigation (Home & Servers Only) */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-2 items-center"
      >
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'servers', label: 'Servers', icon: Globe },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center min-h-[48px] cursor-pointer transition-colors ${
                active ? 'text-sky-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className={`text-[11px] mt-1 ${active ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
