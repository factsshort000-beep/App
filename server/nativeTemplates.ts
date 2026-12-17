import type { WhiteLabelConfig } from '../src/types/vpn.ts';

export function buildAndroidNativeAdMobAndVpnKotlin(config: WhiteLabelConfig): string {
  return `// ============================================================================
// ${config.brandName} — Production Android (Kotlin) AdMob + WireGuard VpnService
// Real Production Ad Unit IDs ONLY (Zero Test Ads)
// Dependencies:
//   implementation("com.google.android.gms:play-services-ads:23.6.0")
//   implementation("com.wireguard.android:tunnel:1.0.20230706")
// AndroidManifest.xml:
//   <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID"
//              android:value="${config.admob.androidAppId}" />
// ============================================================================

package com.whitelabel.vpn.ads

import android.app.Activity
import android.content.Context
import android.net.VpnService
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.google.android.gms.ads.*
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel
import com.wireguard.config.Config
import java.io.ByteArrayInputStream

object AdUnitIds {
    const val BANNER = "${config.admob.bannerAdUnitId}"
    const val REWARDED = "${config.admob.rewardedAdUnitId}"
    const val INTERSTITIAL = "${config.admob.interstitialAdUnitId}"
    const val INTERSTITIAL_COOLDOWN_MS = ${config.admob.interstitialCooldownSec}L * 1000L
}

class NativeAdMobAndVpnBridge(
    private val activity: Activity,
    private val webView: WebView,
    private val bannerContainer: android.view.ViewGroup
) {
    private var rewardedAd: RewardedAd? = null
    private var interstitialAd: InterstitialAd? = null
    private var lastInterstitialShownAt: Long = 0L
    private val mainHandler = Handler(Looper.getMainLooper())
    private val goBackend by lazy { GoBackend(activity.applicationContext) }

    fun initialize() {
        // Production initialization — NEVER set TestDeviceIds in release builds
        MobileAds.initialize(activity) {
            loadBanner()
            preloadRewarded()
            preloadInterstitial()
        }
    }

    private fun loadBanner() {
        mainHandler.post {
            val adView = AdView(activity).apply {
                adUnitId = AdUnitIds.BANNER
                setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(activity, 360))
            }
            bannerContainer.removeAllViews()
            bannerContainer.addView(adView)
            adView.loadAd(AdRequest.Builder().build())
        }
    }

    fun preloadRewarded() {
        RewardedAd.load(
            activity,
            AdUnitIds.REWARDED,
            AdRequest.Builder().build(),
            object : RewardedAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedAd) { rewardedAd = ad }
                override fun onAdFailedToLoad(err: LoadAdError) { rewardedAd = null }
            }
        )
    }

    fun preloadInterstitial() {
        InterstitialAd.load(
            activity,
            AdUnitIds.INTERSTITIAL,
            AdRequest.Builder().build(),
            object : InterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: InterstitialAd) { interstitialAd = ad }
                override fun onAdFailedToLoad(err: LoadAdError) { interstitialAd = null }
            }
        )
    }

    @JavascriptInterface
    fun showRewardedForConnect(callbackId: String) {
        mainHandler.post {
            val ad = rewardedAd
            if (ad == null) {
                preloadRewarded()
                dispatchToWeb(callbackId, """{"available":false,"rewardEarned":false,"status":"unavailable"}""")
                return@post
            }

            var rewardEarned = false
            ad.fullScreenContentCallback = object : FullScreenContentCallback() {
                override fun onAdDismissedFullScreenContent() {
                    rewardedAd = null
                    preloadRewarded()
                    if (rewardEarned) {
                        dispatchToWeb(callbackId, """{"available":true,"rewardEarned":true,"status":"rewarded"}""")
                    } else {
                        // Strict rule: Closed early without earning reward -> DO NOT connect VPN
                        dispatchToWeb(callbackId, """{"available":true,"rewardEarned":false,"status":"dismissed_no_reward"}""")
                    }
                }
                override fun onAdFailedToShowFullScreenContent(err: AdError) {
                    rewardedAd = null
                    preloadRewarded()
                    dispatchToWeb(callbackId, """{"available":false,"rewardEarned":false,"status":"unavailable"}""")
                }
            }

            ad.show(activity) { _ ->
                // Triggered ONLY when user finishes watching the rewarded video
                rewardEarned = true
            }
        }
    }

    @JavascriptInterface
    fun showInterstitialWithCooldown(callbackId: String) {
        mainHandler.post {
            val now = System.currentTimeMillis()
            if (now - lastInterstitialShownAt < AdUnitIds.INTERSTITIAL_COOLDOWN_MS) {
                dispatchToWeb(callbackId, """{"shown":false,"status":"skipped_cooldown"}""")
                return@post
            }
            val ad = interstitialAd
            if (ad == null) {
                preloadInterstitial()
                dispatchToWeb(callbackId, """{"shown":false,"status":"unavailable"}""")
                return@post
            }
            ad.fullScreenContentCallback = object : FullScreenContentCallback() {
                override fun onAdDismissedFullScreenContent() {
                    lastInterstitialShownAt = System.currentTimeMillis()
                    interstitialAd = null
                    preloadInterstitial()
                    dispatchToWeb(callbackId, """{"shown":true,"status":"idle"}""")
                }
            }
            ad.show(activity)
        }
    }

    @JavascriptInterface
    fun startWireGuardTunnel(wgConfText: String) {
        val prepareIntent = VpnService.prepare(activity)
        if (prepareIntent != null) {
            activity.startActivityForResult(prepareIntent, 1001)
            return
        }
        val config = Config.parse(ByteArrayInputStream(wgConfText.toByteArray()))
        val tunnel = object : Tunnel {
            override fun getName() = "${config.shortName.toLowerCase().replace(/[^a-z0-9]/g, '')}"
            override fun onStateChange(newState: Tunnel.State) {}
        }
        goBackend.setState(tunnel, Tunnel.State.UP, config)
    }

    private fun dispatchToWeb(callbackId: String, json: String) {
        mainHandler.post {
            webView.evaluateJavascript("window.__resolveAdMobCallback('\$callbackId', \$json);", null)
        }
    }
}
`;
}

export function buildIosNativeAdMobAndVpnSwift(config: WhiteLabelConfig): string {
  return `// ============================================================================
// ${config.brandName} — Production iOS (Swift) GoogleMobileAds + NEPacketTunnelProvider
// Real Production Ad Unit IDs ONLY (Zero Test Ads)
// Info.plist:
//   GADApplicationIdentifier = ${config.admob.iosAppId}
//   SKAdNetworkItems configured for Google AdMob
// ============================================================================

import UIKit
import GoogleMobileAds
import NetworkExtension

enum ProductionAdUnits {
    static let banner = "${config.admob.bannerAdUnitId}"
    static let rewarded = "${config.admob.rewardedAdUnitId}"
    static let interstitial = "${config.admob.interstitialAdUnitId}"
    static let interstitialCooldown: TimeInterval = ${config.admob.interstitialCooldownSec}
}

final class AdMobManager: NSObject, GADFullScreenContentDelegate {
    private var rewardedAd: GADRewardedAd?
    private var interstitialAd: GADInterstitialAd?
    private var lastInterstitialAt: Date = .distantPast
    private var didEarnReward = false
    private var rewardCompletion: ((Bool, String) -> Void)?

    func start() {
        GADMobileAds.sharedInstance().start { _ in
            self.loadRewarded()
            self.loadInterstitial()
        }
    }

    func makeBannerView(rootVC: UIViewController) -> GADBannerView {
        let banner = GADBannerView(adSize: GADAdSizeBanner)
        banner.adUnitID = ProductionAdUnits.banner
        banner.rootViewController = rootVC
        banner.load(GADRequest())
        return banner
    }

    func loadRewarded() {
        GADRewardedAd.load(withAdUnitID: ProductionAdUnits.rewarded, request: GADRequest()) { ad, _ in
            self.rewardedAd = ad
            self.rewardedAd?.fullScreenContentDelegate = self
        }
    }

    func loadInterstitial() {
        GADInterstitialAd.load(withAdUnitID: ProductionAdUnits.interstitial, request: GADRequest()) { ad, _ in
            self.interstitialAd = ad
            self.interstitialAd?.fullScreenContentDelegate = self
        }
    }

    // Strict Gate: VPN only connects if completion(true, "rewarded") fires
    func presentRewardedGate(from vc: UIViewController, completion: @escaping (Bool, String) -> Void) {
        guard let ad = rewardedAd else {
            loadRewarded()
            completion(false, "unavailable")
            return
        }
        didEarnReward = false
        rewardCompletion = completion
        ad.present(fromRootViewController: vc) {
            self.didEarnReward = true
        }
    }

    func adDidDismissFullScreenContent(_ ad: GADFullScreenPresentingAd) {
        if ad is GADRewardedAd {
            rewardedAd = nil
            loadRewarded()
            rewardCompletion?(didEarnReward, didEarnReward ? "rewarded" : "dismissed_no_reward")
            rewardCompletion = nil
        } else if ad is GADInterstitialAd {
            lastInterstitialAt = Date()
            interstitialAd = nil
            loadInterstitial()
        }
    }

    func presentInterstitialIfReady(from vc: UIViewController) -> String {
        guard Date().timeIntervalSince(lastInterstitialAt) >= ProductionAdUnits.interstitialCooldown else {
            return "skipped_cooldown"
        }
        guard let ad = interstitialAd else {
            loadInterstitial()
            return "unavailable"
        }
        ad.present(fromRootViewController: vc)
        return "showing"
    }
}
`;
}
