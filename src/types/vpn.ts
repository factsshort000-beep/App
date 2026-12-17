export type ThemeMode = 'dark' | 'light';
export type LogoStyle = 'shield' | 'lock' | 'globe';
export type LanguageCode = 'en' | 'hi';
export type VpnPlanId = 'free' | 'pro' | 'enterprise';
export type VpnProtocol = 'WireGuard' | 'Xray-VLESS' | 'OpenVPN';
export type NodeStatus = 'online' | 'maintenance' | 'degraded';
export type DevicePlatform = 'Android' | 'iOS' | 'Windows' | 'macOS' | 'Linux';

export interface AdMobConfig {
  enabled: boolean;
  androidAppId: string;
  iosAppId: string;
  bannerAdUnitId: string;
  rewardedAdUnitId: string;
  interstitialAdUnitId: string;
  requireRewardedOnConnect: boolean;
  interstitialCooldownSec: number;
  interstitialOnServerSwitch: boolean;
  interstitialOnDisconnect: boolean;
}

export interface WhiteLabelConfig {
  brandName: string;
  shortName: string;
  tagline: string;
  domain: string;
  supportEmail: string;
  accentColor: string;
  themeMode: ThemeMode;
  logoStyle: LogoStyle;
  defaultLanguage: LanguageCode;
  noLogsStatement: string;
  admob: AdMobConfig;
}

export type AdPlacementType = 'banner' | 'rewarded' | 'interstitial';
export type AdGateStatus =
  | 'idle'
  | 'loading'
  | 'showing'
  | 'rewarded'
  | 'dismissed_no_reward'
  | 'unavailable'
  | 'skipped_cooldown';

export interface AdEventRecord {
  id: string;
  timestamp: string;
  placement: AdPlacementType;
  adUnitId: string;
  status: AdGateStatus;
  detail: string;
}

export interface VpnUser {
  id: string;
  identifier: string;
  authType: 'email' | 'phone';
  plan: VpnPlanId;
  maxDevices: number;
  activeDevicesCount: number;
  bandwidthLimitGb: number;
  bandwidthUsedMb: number;
  status: 'active' | 'suspended';
  createdAt: string;
}

export interface VpnNode {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  city: string;
  endpointIp: string;
  port: number;
  protocol: VpnProtocol;
  publicKey: string;
  subnetCidr: string;
  dnsServers: string;
  latencyMs: number;
  loadPercent: number;
  uptimePercent: number;
  bandwidthMbps: number;
  maxPeers: number;
  activePeers: number;
  status: NodeStatus;
  supportsStreaming: boolean;
  supportsP2P: boolean;
  lastHeartbeat: string;
}

export interface DevicePeer {
  id: string;
  userId: string;
  nodeId: string;
  nodeName?: string;
  nodeCountryCode?: string;
  deviceName: string;
  platform: DevicePlatform;
  publicKey: string;
  assignedIp: string;
  lastHandshake: string | null;
  rxBytes: number;
  txBytes: number;
  createdAt: string;
}

export interface ProvisionedPeerResult {
  peer: DevicePeer;
  privateKey: string;
  wireguardConfig: string;
  qrCodeDataUrl: string;
}

export interface TunnelSettings {
  killSwitch: boolean;
  dnsLeakProtection: boolean;
  ipv6LeakProtection: boolean;
  autoConnect: boolean;
  splitTunnelMode: 'off' | 'bypass_local' | 'custom';
  splitTunnelApps: string[];
  splitTunnelDomains: string[];
  preferredProtocol: VpnProtocol;
  customDns: string;
}

export interface AdminOverview {
  totalUsers: number;
  activePeers: number;
  onlineNodes: number;
  totalNodes: number;
  aggregateThroughputMbps: number;
  avgLatencyMs: number;
}
