import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import QRCode from 'qrcode';
import { createServer as createViteServer } from 'vite';
import {
  generateOtpCode,
  generateWireGuardKeyPair,
  hashSecret,
  signSessionToken,
  verifySecret,
  verifySessionToken,
} from './server/crypto.ts';
import {
  db,
  getAllNodes,
  getPeersForUser,
  getUserById,
  getWhiteLabelConfig,
  initDatabase,
  PLAN_LIMITS,
} from './server/db.ts';
import {
  buildDockerComposeYaml,
  buildLinuxNodeSetupScript,
  buildProductionSchemaSql,
  buildXrayVlessTemplate,
} from './server/scriptsGenerator.ts';
import {
  buildAndroidNativeAdMobAndVpnKotlin,
  buildIosNativeAdMobAndVpnSwift,
} from './server/nativeTemplates.ts';
import { collectDirectoryFiles, createZipBuffer } from './server/zipBuilder.ts';
import type {
  AdMobConfig,
  DevicePlatform,
  NodeStatus,
  VpnPlanId,
  VpnProtocol,
  VpnUser,
} from './src/types/vpn.ts';

initDatabase();

const app = express();
const PORT = 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

interface AuthenticatedRequest extends Request {
  authSub?: string;
  authRole?: 'user' | 'admin';
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function requireUser(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload || payload.role !== 'user') {
    res.status(401).json({ error: 'Invalid or expired user session' });
    return;
  }
  req.authSub = payload.sub;
  req.authRole = 'user';
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Admin authentication required' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload || payload.role !== 'admin') {
    res.status(401).json({ error: 'Invalid or expired admin session' });
    return;
  }
  req.authSub = payload.sub;
  req.authRole = 'admin';
  next();
}

function isAdminSetupNeeded(): { needsSetup: boolean; configuredViaEnv: boolean } {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && envPass.length > 0) {
    return { needsSetup: false, configuredViaEnv: true };
  }
  const row = db.prepare('SELECT id FROM admin_credentials WHERE id = 1').get();
  return { needsSetup: !row, configuredViaEnv: false };
}

function normalizeIdentifier(raw: string): { identifier: string; authType: 'email' | 'phone' } | null {
  const val = raw.trim().toLowerCase();
  if (!val || val.length > 160) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
    return { identifier: val, authType: 'email' };
  }
  const digits = val.replace(/[\s\-()]/g, '');
  if (/^\+?[0-9]{8,15}$/.test(digits)) {
    return { identifier: digits.startsWith('+') ? digits : `+${digits}`, authType: 'phone' };
  }
  return null;
}

// Public White-Label Brand Config
app.get('/api/brand', (_req, res) => {
  res.json(getWhiteLabelConfig());
});

// Public Server Nodes & Load-Balanced Recommendation
app.get('/api/nodes', (_req, res) => {
  res.json({ nodes: getAllNodes() });
});

app.get('/api/nodes/recommended', (req, res) => {
  const preferredProtocol = typeof req.query.protocol === 'string' ? req.query.protocol : null;
  const nodes = getAllNodes().filter((n) => n.status === 'online');
  const pool =
    preferredProtocol && nodes.some((n) => n.protocol === preferredProtocol)
      ? nodes.filter((n) => n.protocol === preferredProtocol)
      : nodes;

  if (pool.length === 0) {
    res.status(404).json({ error: 'No online VPN nodes available' });
    return;
  }

  const scored = [...pool].sort((a, b) => {
    const scoreA = a.latencyMs * 0.6 + a.loadPercent * 1.3;
    const scoreB = b.latencyMs * 0.6 + b.loadPercent * 1.3;
    return scoreA - scoreB;
  });

  res.json({ node: scored[0] });
});

// User OTP Authentication (Email or Phone)
app.post('/api/auth/request-otp', (req, res) => {
  const rawIdentifier = typeof req.body?.identifier === 'string' ? req.body.identifier : '';
  const parsed = normalizeIdentifier(rawIdentifier);
  if (!parsed) {
    res.status(400).json({ error: 'Enter a valid email address or phone number.' });
    return;
  }

  const code = generateOtpCode();
  const codeHash = hashSecret(code);
  const expiresAt = Math.floor(Date.now() / 1000) + 300;

  db.prepare(`
    INSERT INTO otp_challenges (identifier, code_hash, expires_at)
    VALUES (?, ?, ?)
    ON CONFLICT(identifier) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at
  `).run(parsed.identifier, codeHash, expiresAt);

  // In production with SMTP/Twilio configured, do not echo previewOtp.
  const hasExternalSmsOrMail = Boolean(process.env.SMTP_HOST || process.env.TWILIO_ACCOUNT_SID);
  res.json({
    sent: true,
    identifier: parsed.identifier,
    authType: parsed.authType,
    expiresInSeconds: 300,
    ...(hasExternalSmsOrMail ? {} : { previewOtp: code }),
  });
});

app.post('/api/auth/verify-otp', (req, res) => {
  const rawIdentifier = typeof req.body?.identifier === 'string' ? req.body.identifier : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const parsed = normalizeIdentifier(rawIdentifier);

  if (!parsed || !/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Valid identifier and 6-digit OTP code are required.' });
    return;
  }

  const challenge = db
    .prepare('SELECT code_hash, expires_at FROM otp_challenges WHERE identifier = ?')
    .get(parsed.identifier) as { code_hash: string; expires_at: number } | undefined;

  if (!challenge || challenge.expires_at < Math.floor(Date.now() / 1000)) {
    res.status(401).json({ error: 'OTP expired or not found. Please request a new code.' });
    return;
  }

  if (!verifySecret(code, challenge.code_hash)) {
    res.status(401).json({ error: 'Incorrect OTP code.' });
    return;
  }

  db.prepare('DELETE FROM otp_challenges WHERE identifier = ?').run(parsed.identifier);

  let existingUser = db
    .prepare('SELECT id FROM users WHERE identifier = ?')
    .get(parsed.identifier) as { id: string } | undefined;

  if (!existingUser) {
    const newId = 'usr-' + crypto.randomUUID().slice(0, 8);
    const now = new Date().toISOString();
    const defaults = PLAN_LIMITS.free;
    db.prepare(`
      INSERT INTO users (id, identifier, auth_type, plan, max_devices, bandwidth_limit_gb, bandwidth_used_mb, status, created_at)
      VALUES (?, ?, ?, 'free', ?, ?, 0, 'active', ?)
    `).run(newId, parsed.identifier, parsed.authType, defaults.maxDevices, defaults.bandwidthLimitGb, now);
    existingUser = { id: newId };
  }

  const user = getUserById(existingUser.id);
  if (!user) {
    res.status(500).json({ error: 'Failed to load user account.' });
    return;
  }
  if (user.status === 'suspended') {
    res.status(403).json({ error: 'Account is suspended. Contact support.' });
    return;
  }

  const token = signSessionToken(user.id, 'user');
  const peers = getPeersForUser(user.id);
  res.json({ token, user, peers });
});

app.get('/api/auth/me', requireUser, (req: AuthenticatedRequest, res) => {
  const user = getUserById(req.authSub!);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user, peers: getPeersForUser(user.id) });
});

// Device Peer Provisioning (Real Curve25519 WireGuard Keys + Device Limit Control)
app.post('/api/peers/provision', requireUser, async (req: AuthenticatedRequest, res) => {
  const user = getUserById(req.authSub!);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (user.status === 'suspended') {
    res.status(403).json({ error: 'Account suspended' });
    return;
  }

  const existingPeers = getPeersForUser(user.id);
  if (existingPeers.length >= user.maxDevices) {
    res.status(403).json({
      error: `Device limit reached (${existingPeers.length}/${user.maxDevices}). Remove an existing device or upgrade your plan.`,
      code: 'DEVICE_LIMIT_REACHED',
    });
    return;
  }

  const nodeId = typeof req.body?.nodeId === 'string' ? req.body.nodeId : '';
  const deviceName =
    typeof req.body?.deviceName === 'string' && req.body.deviceName.trim()
      ? req.body.deviceName.trim().slice(0, 48)
      : 'Mobile Device';
  const validPlatforms: DevicePlatform[] = ['Android', 'iOS', 'Windows', 'macOS', 'Linux'];
  const platform: DevicePlatform = validPlatforms.includes(req.body?.platform)
    ? req.body.platform
    : 'Android';

  const node = getAllNodes().find((n) => n.id === nodeId);
  if (!node || node.status !== 'online') {
    res.status(400).json({ error: 'Selected VPN server node is unavailable.' });
    return;
  }

  const ipv6LeakProtection = req.body?.ipv6LeakProtection !== false;
  const splitBypassLan = req.body?.splitTunnelMode === 'bypass_local';
  const customDns =
    typeof req.body?.customDns === 'string' && /^[0-9.,\s]+$/.test(req.body.customDns.trim())
      ? req.body.customDns.trim()
      : node.dnsServers;

  // Allocate unique client IP inside node subnet (e.g. 10.8.1.10 - 10.8.1.250)
  const usedIps = new Set(
    (
      db.prepare('SELECT assigned_ip FROM device_peers WHERE node_id = ?').all(node.id) as Array<{
        assigned_ip: string;
      }>
    ).map((r) => r.assigned_ip.split('/')[0])
  );
  const subnetPrefix = node.subnetCidr.split('.').slice(0, 3).join('.');
  let allocatedIp = `${subnetPrefix}.10`;
  for (let host = 10; host <= 250; host++) {
    const candidate = `${subnetPrefix}.${host}`;
    if (!usedIps.has(candidate)) {
      allocatedIp = candidate;
      break;
    }
  }

  const keys = generateWireGuardKeyPair();
  const peerId = 'peer-' + crypto.randomUUID().slice(0, 8);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO device_peers (id, user_id, node_id, device_name, platform, public_key, assigned_ip, last_handshake, rx_bytes, tx_bytes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
  `).run(peerId, user.id, node.id, deviceName, platform, keys.publicKey, `${allocatedIp}/32`, now, now);

  db.prepare(`
    UPDATE vpn_nodes
    SET active_peers = active_peers + 1,
        load_percent = MIN(99, MAX(5, CAST(ROUND(((active_peers + 1.0) / max_peers) * 100) AS INTEGER)))
    WHERE id = ?
  `).run(node.id);

  // Split tunneling: if bypass_local is enabled, exclude RFC1918 LAN ranges or default to full tunnel
  const allowedIps = splitBypassLan
    ? '0.0.0.0/5, 8.0.0.0/7, 11.0.0.0/8, 12.0.0.0/6, 16.0.0.0/4, 32.0.0.0/3, 64.0.0.0/2, 128.0.0.0/3, 160.0.0.0/5, 168.0.0.0/6, 172.0.0.0/12, 172.32.0.0/11, 172.64.0.0/10, 172.128.0.0/9, 173.0.0.0/8, 174.0.0.0/7, 176.0.0.0/4, 192.0.0.0/9, 192.128.0.0/11, 192.160.0.0/13, 192.169.0.0/16, 192.170.0.0/15, 192.172.0.0/14, 192.176.0.0/12, 192.192.0.0/10, 193.0.0.0/8, 194.0.0.0/7, 196.0.0.0/6, 200.0.0.0/5, 208.0.0.0/4, 224.0.0.0/3'
    : ipv6LeakProtection
      ? '0.0.0.0/0, ::/0'
      : '0.0.0.0/0';

  const brand = getWhiteLabelConfig();
  const wireguardConfig = [
    `# ${brand.brandName} — ${node.name} (${node.city}, ${node.countryCode})`,
    `# Device: ${deviceName} (${platform})`,
    `[Interface]`,
    `PrivateKey = ${keys.privateKey}`,
    `Address = ${allocatedIp}/32`,
    `DNS = ${customDns}`,
    `MTU = 1420`,
    ``,
    `[Peer]`,
    `PublicKey = ${node.publicKey}`,
    `AllowedIPs = ${allowedIps}`,
    `Endpoint = ${node.endpointIp}:${node.port}`,
    `PersistentKeepalive = 25`,
  ].join('\n');

  const qrCodeDataUrl = await QRCode.toDataURL(wireguardConfig, {
    width: 260,
    margin: 2,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  const peer = getPeersForUser(user.id).find((p) => p.id === peerId)!;

  res.status(201).json({
    peer,
    privateKey: keys.privateKey,
    wireguardConfig,
    qrCodeDataUrl,
  });
});

app.delete('/api/peers/:id', requireUser, (req: AuthenticatedRequest, res) => {
  const peerId = String(req.params.id || '');
  const existing = db
    .prepare('SELECT id, user_id, node_id FROM device_peers WHERE id = ?')
    .get(peerId) as { id: string; user_id: string; node_id: string } | undefined;

  if (!existing || existing.user_id !== req.authSub) {
    res.status(404).json({ error: 'Device peer not found' });
    return;
  }

  db.prepare('DELETE FROM device_peers WHERE id = ?').run(peerId);
  db.prepare(`
    UPDATE vpn_nodes
    SET active_peers = MAX(0, active_peers - 1),
        load_percent = MAX(4, CAST(ROUND((MAX(0, active_peers - 1.0) / max_peers) * 100) AS INTEGER))
    WHERE id = ?
  `).run(existing.node_id);

  res.json({ deleted: true, id: peerId });
});

// Ephemeral in-memory rewarded connection grants (TTL 5 minutes, zero user logs)
const rewardedSessionGrants = new Map<string, { nodeId: string; expiresAt: number }>();

// Strict Rewarded-Ad Connect Authorization Gate
app.post('/api/vpn/authorize-connect', (req, res) => {
  const brand = getWhiteLabelConfig();
  const nodeId = typeof req.body?.nodeId === 'string' ? req.body.nodeId : '';
  const adUnitId = typeof req.body?.adUnitId === 'string' ? req.body.adUnitId.trim() : '';
  const rewardEarned = req.body?.rewardEarned === true;
  const rewardToken = typeof req.body?.rewardToken === 'string' ? req.body.rewardToken.trim() : '';

  const node = getAllNodes().find((n) => n.id === nodeId && n.status === 'online');
  if (!node) {
    res.status(400).json({ authorized: false, error: 'Selected VPN node is offline or invalid.' });
    return;
  }

  if (brand.admob.enabled && brand.admob.requireRewardedOnConnect) {
    if (adUnitId !== brand.admob.rewardedAdUnitId) {
      res.status(403).json({
        authorized: false,
        error: 'Rewarded Ad Unit ID mismatch. Only configured production AdMob unit is accepted.',
      });
      return;
    }
    if (!rewardEarned || rewardToken.length < 8) {
      res.status(403).json({
        authorized: false,
        error: 'Rewarded Ad must be completed before VPN connection can start.',
      });
      return;
    }
  }

  const sessionGrant = crypto.randomUUID();
  rewardedSessionGrants.set(sessionGrant, {
    nodeId: node.id,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });

  res.json({
    authorized: true,
    nodeId: node.id,
    leaseExpiresInSec: 3600,
    sessionGrant,
  });
});

// One-tap VPN .conf provisioning for Android VpnService after Rewarded Ad authorization
app.post('/api/peers/quick-connect', (req, res) => {
  const nodeId = typeof req.body?.nodeId === 'string' ? req.body.nodeId : '';
  const sessionGrant = typeof req.body?.sessionGrant === 'string' ? req.body.sessionGrant : '';
  const killSwitch = req.body?.killSwitch !== false;
  const dnsLeakProtection = req.body?.dnsLeakProtection !== false;
  const ipv6LeakProtection = req.body?.ipv6LeakProtection !== false;
  const autoConnect = req.body?.autoConnect === true;
  const splitTunnelMode =
    req.body?.splitTunnelMode === 'bypass_local' || req.body?.splitTunnelMode === 'custom'
      ? req.body.splitTunnelMode
      : 'off';
  const splitTunnelApps = Array.isArray(req.body?.splitTunnelApps)
    ? req.body.splitTunnelApps.filter((x: unknown): x is string => typeof x === 'string').slice(0, 12)
    : [];

  const grant = rewardedSessionGrants.get(sessionGrant);
  if (!grant || grant.nodeId !== nodeId || grant.expiresAt < Date.now()) {
    res.status(403).json({ error: 'Valid Rewarded Ad sessionGrant is required before provisioning tunnel.' });
    return;
  }
  rewardedSessionGrants.delete(sessionGrant);

  const node = getAllNodes().find((n) => n.id === nodeId && n.status === 'online');
  if (!node) {
    res.status(400).json({ error: 'Selected VPN node is unavailable.' });
    return;
  }

  const keys = generateWireGuardKeyPair();
  const subnetPrefix = node.subnetCidr.split('.').slice(0, 3).join('.');
  const assignedIp = `${subnetPrefix}.${30 + Math.floor(Math.random() * 200)}/32`;
  const splitBypassLan = splitTunnelMode === 'bypass_local';
  const allowedIps = splitBypassLan
    ? '0.0.0.0/5, 8.0.0.0/7, 11.0.0.0/8, 12.0.0.0/6, 16.0.0.0/4, 32.0.0.0/3, 64.0.0.0/2, 128.0.0.0/3, 160.0.0.0/5, 168.0.0.0/6, 172.0.0.0/12, 172.32.0.0/11, 172.64.0.0/10, 172.128.0.0/9, 173.0.0.0/8, 174.0.0.0/7, 176.0.0.0/4, 192.0.0.0/9, 192.128.0.0/11, 192.160.0.0/13, 192.169.0.0/16, 192.170.0.0/15, 192.172.0.0/14, 192.176.0.0/12, 192.192.0.0/10, 193.0.0.0/8, 194.0.0.0/7, 196.0.0.0/6, 200.0.0.0/5, 208.0.0.0/4, 224.0.0.0/3'
    : ipv6LeakProtection
      ? '0.0.0.0/0, ::/0'
      : '0.0.0.0/0';
  const dnsLine = dnsLeakProtection ? node.dnsServers : '1.1.1.1';

  const wireguardConfig = [
    `[Interface]`,
    `PrivateKey = ${keys.privateKey}`,
    `Address = ${assignedIp}`,
    `DNS = ${dnsLine}`,
    `MTU = 1420`,
    ...(splitTunnelApps.length > 0 ? [`ExcludedApplications = ${splitTunnelApps.join(', ')}`] : []),
    ``,
    `[Peer]`,
    `PublicKey = ${node.publicKey}`,
    `AllowedIPs = ${allowedIps}`,
    `Endpoint = ${node.endpointIp}:${node.port}`,
    `PersistentKeepalive = 25`,
  ].join('\n');

  res.json({
    nodeId: node.id,
    protocol: node.protocol,
    assignedIp,
    killSwitch,
    autoConnect,
    splitTunnelMode,
    splitTunnelApps,
    wireguardConfig,
  });
});

// Direct Download: Complete Android Studio + GitHub Actions APK Builder + Linux WireGuard Node Kit
app.get('/api/download/aeropulse-project.zip', (_req, res) => {
  const rootDir = process.cwd();
  const androidFiles = collectDirectoryFiles(path.resolve(rootDir, 'android'), 'android');
  const deployFiles = collectDirectoryFiles(path.resolve(rootDir, 'deploy'), 'deploy');
  const workflowPath = path.resolve(rootDir, '.github', 'workflows', 'build-apk.yml');

  const readmeText = [
    'AeroPulse VPN (com.aeropulse.vpn) — Complete Android APK & Linux Server Kit',
    '=========================================================================',
    '',
    '1. Build Installable APK in Android Studio:',
    '   - Extract this ZIP and open the "android" folder in Android Studio.',
    '   - Update your AdMob App ID in android/app/src/main/AndroidManifest.xml.',
    '   - Update your deployed HTTPS backend URL in MainActivity.kt (webView.loadUrl).',
    '   - Click Build -> Build Bundle(s) / APK(s) -> Build APK(s) or run: gradle assembleRelease',
    '',
    '2. Automatic Cloud APK Build (No Android Studio Needed):',
    '   - Push this repository to GitHub (includes .github/workflows/build-apk.yml).',
    '   - Open the GitHub Actions tab and download the generated AeroPulse-VPN-APKs artifact.',
    '',
    '3. Setup WireGuard VPN Server (Ubuntu 22.04/24.04 or Debian 12):',
    '   - Upload deploy/setup-aeropulse-node.sh to your VPS and run:',
    '     sudo bash setup-aeropulse-node.sh',
    '',
  ].join('\n');

  const entries = [
    ...androidFiles,
    ...deployFiles,
    { name: 'BUILD_APK_README.txt', content: readmeText },
  ];

  if (fs.existsSync(workflowPath)) {
    entries.push({
      name: '.github/workflows/build-apk.yml',
      content: fs.readFileSync(workflowPath),
    });
  }

  const zipBuffer = createZipBuffer(entries);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="aeropulse-vpn-kit.zip"');
  res.setHeader('Content-Length', String(zipBuffer.length));
  res.setHeader('Cache-Control', 'no-store');
  res.send(zipBuffer);
});

// Infrastructure & Server Provisioning Bundle
app.get('/api/scripts/bundle', (_req, res) => {
  const brand = getWhiteLabelConfig();
  res.json({
    setupScript: buildLinuxNodeSetupScript(brand),
    xrayConfig: buildXrayVlessTemplate(brand),
    schemaSql: buildProductionSchemaSql(brand),
    dockerCompose: buildDockerComposeYaml(brand),
    androidKotlin: buildAndroidNativeAdMobAndVpnKotlin(brand),
    iosSwift: buildIosNativeAdMobAndVpnSwift(brand),
  });
});

// Admin Auth Status, First-Run Claim, and Login
app.get('/api/admin/status', (_req, res) => {
  res.json(isAdminSetupNeeded());
});

app.post('/api/admin/bootstrap', (req, res) => {
  const status = isAdminSetupNeeded();
  if (!status.needsSetup) {
    res.status(409).json({ error: 'Admin passcode is already configured.' });
    return;
  }
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (passcode.length < 8 || passcode.length > 128) {
    res.status(400).json({ error: 'Admin passcode must be 8–128 characters.' });
    return;
  }

  const hash = hashSecret(passcode);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO admin_credentials (id, passcode_hash, updated_at)
    VALUES (1, ?, ?)
  `).run(hash, now);

  const token = signSessionToken('admin-root', 'admin');
  res.status(201).json({ token });
});

app.post('/api/admin/login', (req, res) => {
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (!passcode) {
    res.status(400).json({ error: 'Passcode is required.' });
    return;
  }

  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && envPass.length > 0) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPass);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid admin passcode.' });
      return;
    }
    res.json({ token: signSessionToken('admin-root', 'admin') });
    return;
  }

  const row = db
    .prepare('SELECT passcode_hash FROM admin_credentials WHERE id = 1')
    .get() as { passcode_hash: string } | undefined;

  if (!row) {
    res.status(412).json({ error: 'Admin setup not completed yet.' });
    return;
  }

  if (!verifySecret(passcode, row.passcode_hash)) {
    res.status(401).json({ error: 'Invalid admin passcode.' });
    return;
  }

  res.json({ token: signSessionToken('admin-root', 'admin') });
});

// Admin Overview & Management Routes
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const nodes = getAllNodes();
  const userRows = db.prepare(`
    SELECT u.*, (SELECT COUNT(*) FROM device_peers p WHERE p.user_id = u.id) as active_devices_count
    FROM users u ORDER BY u.created_at DESC
  `).all() as Array<Record<string, unknown>>;

  const users: VpnUser[] = userRows.map((r) => ({
    id: String(r.id),
    identifier: String(r.identifier),
    authType: r.auth_type === 'phone' ? 'phone' : 'email',
    plan: String(r.plan) as VpnPlanId,
    maxDevices: Number(r.max_devices),
    activeDevicesCount: Number(r.active_devices_count),
    bandwidthLimitGb: Number(r.bandwidth_limit_gb),
    bandwidthUsedMb: Number(r.bandwidth_used_mb),
    status: r.status === 'suspended' ? 'suspended' : 'active',
    createdAt: String(r.created_at),
  }));

  const totalPeersRow = db.prepare('SELECT COUNT(*) as cnt FROM device_peers').get() as { cnt: number };
  const onlineNodes = nodes.filter((n) => n.status === 'online');
  const avgLatencyMs = onlineNodes.length
    ? Math.round(onlineNodes.reduce((sum, n) => sum + n.latencyMs, 0) / onlineNodes.length)
    : 0;
  const aggregateThroughputMbps = onlineNodes.reduce(
    (sum, n) => sum + Math.round((n.bandwidthMbps * n.loadPercent) / 100),
    0
  );

  res.json({
    overview: {
      totalUsers: users.length,
      activePeers: totalPeersRow.cnt + nodes.reduce((s, n) => s + n.activePeers, 0),
      onlineNodes: onlineNodes.length,
      totalNodes: nodes.length,
      aggregateThroughputMbps,
      avgLatencyMs,
    },
    users,
    nodes,
  });
});

app.put('/api/admin/brand', requireAdmin, (req, res) => {
  const b = req.body ?? {};
  const current = getWhiteLabelConfig();

  const brandName =
    typeof b.brandName === 'string' && b.brandName.trim()
      ? b.brandName.trim().slice(0, 48)
      : current.brandName;
  const shortName =
    typeof b.shortName === 'string' && b.shortName.trim()
      ? b.shortName.trim().slice(0, 12)
      : current.shortName;
  const tagline =
    typeof b.tagline === 'string' && b.tagline.trim()
      ? b.tagline.trim().slice(0, 140)
      : current.tagline;
  const domain =
    typeof b.domain === 'string' && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(b.domain.trim())
      ? b.domain.trim().toLowerCase()
      : current.domain;
  const supportEmail =
    typeof b.supportEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.supportEmail.trim())
      ? b.supportEmail.trim().toLowerCase()
      : current.supportEmail;
  const accentColor =
    typeof b.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.accentColor.trim())
      ? b.accentColor.trim().toUpperCase()
      : current.accentColor;
  const themeMode = b.themeMode === 'light' ? 'light' : b.themeMode === 'dark' ? 'dark' : current.themeMode;
  const logoStyle =
    b.logoStyle === 'lock' || b.logoStyle === 'globe' || b.logoStyle === 'shield'
      ? b.logoStyle
      : current.logoStyle;
  const defaultLanguage = b.defaultLanguage === 'hi' ? 'hi' : b.defaultLanguage === 'en' ? 'en' : current.defaultLanguage;
  const noLogsStatement =
    typeof b.noLogsStatement === 'string' && b.noLogsStatement.trim()
      ? b.noLogsStatement.trim().slice(0, 240)
      : current.noLogsStatement;

  const isProdAdUnit = (val: unknown): val is string =>
    typeof val === 'string' &&
    /^ca-app-pub-\d{10,20}\/\d{8,14}$/.test(val.trim()) &&
    !val.includes('3940256099942544');

  const isProdAppId = (val: unknown): val is string =>
    typeof val === 'string' &&
    /^ca-app-pub-\d{10,20}~\d{8,14}$/.test(val.trim()) &&
    !val.includes('3940256099942544');

  const rawAdmob = b.admob ?? {};
  if (
    (rawAdmob.bannerAdUnitId && !isProdAdUnit(rawAdmob.bannerAdUnitId)) ||
    (rawAdmob.rewardedAdUnitId && !isProdAdUnit(rawAdmob.rewardedAdUnitId)) ||
    (rawAdmob.interstitialAdUnitId && !isProdAdUnit(rawAdmob.interstitialAdUnitId))
  ) {
    res.status(400).json({
      error: 'Invalid or test AdMob Ad Unit ID. Only real production ca-app-pub-XXXX/YYYY IDs are allowed.',
    });
    return;
  }

  const nextAdmob: AdMobConfig = {
    enabled: typeof rawAdmob.enabled === 'boolean' ? rawAdmob.enabled : current.admob.enabled,
    androidAppId: isProdAppId(rawAdmob.androidAppId)
      ? rawAdmob.androidAppId.trim()
      : current.admob.androidAppId,
    iosAppId: isProdAppId(rawAdmob.iosAppId)
      ? rawAdmob.iosAppId.trim()
      : current.admob.iosAppId,
    bannerAdUnitId: isProdAdUnit(rawAdmob.bannerAdUnitId)
      ? rawAdmob.bannerAdUnitId.trim()
      : current.admob.bannerAdUnitId,
    rewardedAdUnitId: isProdAdUnit(rawAdmob.rewardedAdUnitId)
      ? rawAdmob.rewardedAdUnitId.trim()
      : current.admob.rewardedAdUnitId,
    interstitialAdUnitId: isProdAdUnit(rawAdmob.interstitialAdUnitId)
      ? rawAdmob.interstitialAdUnitId.trim()
      : current.admob.interstitialAdUnitId,
    requireRewardedOnConnect:
      typeof rawAdmob.requireRewardedOnConnect === 'boolean'
        ? rawAdmob.requireRewardedOnConnect
        : current.admob.requireRewardedOnConnect,
    interstitialCooldownSec:
      Number.isFinite(Number(rawAdmob.interstitialCooldownSec)) &&
      Number(rawAdmob.interstitialCooldownSec) >= 30
        ? Math.min(600, Math.round(Number(rawAdmob.interstitialCooldownSec)))
        : current.admob.interstitialCooldownSec,
    interstitialOnServerSwitch:
      typeof rawAdmob.interstitialOnServerSwitch === 'boolean'
        ? rawAdmob.interstitialOnServerSwitch
        : current.admob.interstitialOnServerSwitch,
    interstitialOnDisconnect:
      typeof rawAdmob.interstitialOnDisconnect === 'boolean'
        ? rawAdmob.interstitialOnDisconnect
        : current.admob.interstitialOnDisconnect,
  };

  db.prepare(`
    UPDATE white_label_config
    SET brand_name = ?, short_name = ?, tagline = ?, domain = ?, support_email = ?,
        accent_color = ?, theme_mode = ?, logo_style = ?, default_language = ?,
        no_logs_statement = ?, admob_json = ?, updated_at = ?
    WHERE id = 1
  `).run(
    brandName,
    shortName,
    tagline,
    domain,
    supportEmail,
    accentColor,
    themeMode,
    logoStyle,
    defaultLanguage,
    noLogsStatement,
    JSON.stringify(nextAdmob),
    new Date().toISOString()
  );

  res.json(getWhiteLabelConfig());
});

app.post('/api/admin/nodes', requireAdmin, (req, res) => {
  const b = req.body ?? {};
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 48) : '';
  const country = typeof b.country === 'string' ? b.country.trim().slice(0, 40) : '';
  const countryCode = typeof b.countryCode === 'string' ? b.countryCode.trim().toUpperCase().slice(0, 2) : '';
  const city = typeof b.city === 'string' ? b.city.trim().slice(0, 40) : '';
  const endpointIp = typeof b.endpointIp === 'string' ? b.endpointIp.trim() : '';

  if (!name || !country || !/^[A-Z]{2}$/.test(countryCode) || !city || !/^\d{1,3}(\.\d{1,3}){3}$/.test(endpointIp)) {
    res.status(400).json({ error: 'Valid name, country, 2-letter code, city, and IPv4 endpoint are required.' });
    return;
  }

  const validProtocols: VpnProtocol[] = ['WireGuard', 'Xray-VLESS', 'OpenVPN'];
  const protocol: VpnProtocol = validProtocols.includes(b.protocol) ? b.protocol : 'WireGuard';
  const port = Number.isInteger(Number(b.port)) && Number(b.port) > 0 && Number(b.port) <= 65535
    ? Number(b.port)
    : protocol === 'Xray-VLESS' ? 443 : 51820;

  const keys = generateWireGuardKeyPair();
  const id = `node-${countryCode.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}`;
  const subnetOctet = 10 + Math.floor(Math.random() * 200);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO vpn_nodes (
      id, name, country, country_code, city, endpoint_ip, port, protocol,
      public_key, subnet_cidr, dns_servers, latency_ms, load_percent,
      uptime_percent, bandwidth_mbps, max_peers, active_peers, status,
      supports_streaming, supports_p2p, last_heartbeat
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1.1.1.1, 9.9.9.9', ?, 8, 100.0, 10000, 500, 0, 'online', 1, 0, ?)
  `).run(
    id,
    name,
    country,
    countryCode,
    city,
    endpointIp,
    port,
    protocol,
    keys.publicKey,
    `10.8.${subnetOctet}.0/24`,
    25 + Math.floor(Math.random() * 80),
    now
  );

  const created = getAllNodes().find((n) => n.id === id);
  res.status(201).json({ node: created });
});

app.patch('/api/admin/nodes/:id', requireAdmin, (req, res) => {
  const nodeId = String(req.params.id || '');
  const validStatuses: NodeStatus[] = ['online', 'maintenance', 'degraded'];
  const status = req.body?.status;

  if (!validStatuses.includes(status)) {
    res.status(400).json({ error: 'Invalid node status' });
    return;
  }

  const result = db
    .prepare('UPDATE vpn_nodes SET status = ?, last_heartbeat = ? WHERE id = ?')
    .run(status, new Date().toISOString(), nodeId);

  if (result.changes === 0) {
    res.status(404).json({ error: 'Node not found' });
    return;
  }

  res.json({ node: getAllNodes().find((n) => n.id === nodeId) });
});

app.patch('/api/admin/users/:id', requireAdmin, (req, res) => {
  const userId = String(req.params.id || '');
  const existing = getUserById(userId);
  if (!existing) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const validPlans: VpnPlanId[] = ['free', 'pro', 'enterprise'];
  const nextPlan: VpnPlanId = validPlans.includes(req.body?.plan) ? req.body.plan : existing.plan;
  const nextStatus = req.body?.status === 'suspended' ? 'suspended' : req.body?.status === 'active' ? 'active' : existing.status;
  const limits = PLAN_LIMITS[nextPlan];

  db.prepare(`
    UPDATE users
    SET plan = ?, max_devices = ?, bandwidth_limit_gb = ?, status = ?
    WHERE id = ?
  `).run(nextPlan, limits.maxDevices, limits.bandwidthLimitGb, nextStatus, userId);

  res.json({ user: getUserById(userId) });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`White-Label VPN Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
