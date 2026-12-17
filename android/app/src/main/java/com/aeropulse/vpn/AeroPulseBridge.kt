package com.aeropulse.vpn

import android.app.Activity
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
import java.util.concurrent.Executors

object AeroPulseAdUnits {
    const val BANNER = "ca-app-pub-8270222141185971/9936200346"
    const val REWARDED = "ca-app-pub-8270222141185971/2274421455"
    const val INTERSTITIAL = "ca-app-pub-8270222141185971/9277457898"
    const val INTERSTITIAL_COOLDOWN_MS = 90_000L
}

class AeroPulseBridge(
    private val activity: Activity,
    private val webView: WebView,
    private val onRequestVpnPermission: (android.content.Intent, String) -> Unit
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val goBackend by lazy { GoBackend(activity.applicationContext) }

    private var rewardedAd: RewardedAd? = null
    private var interstitialAd: InterstitialAd? = null
    private var lastInterstitialShownAt: Long = 0L
    private var activeTunnel: Tunnel? = null

    fun initializeAds() {
        // Production Google Mobile Ads SDK initialization (Zero Test Devices)
        MobileAds.initialize(activity) {
            preloadRewarded()
            preloadInterstitial()
        }
    }

    fun preloadRewarded() {
        mainHandler.post {
            RewardedAd.load(
                activity,
                AeroPulseAdUnits.REWARDED,
                AdRequest.Builder().build(),
                object : RewardedAdLoadCallback() {
                    override fun onAdLoaded(ad: RewardedAd) {
                        rewardedAd = ad
                    }
                    override fun onAdFailedToLoad(err: LoadAdError) {
                        rewardedAd = null
                    }
                }
            )
        }
    }

    fun preloadInterstitial() {
        mainHandler.post {
            InterstitialAd.load(
                activity,
                AeroPulseAdUnits.INTERSTITIAL,
                AdRequest.Builder().build(),
                object : InterstitialAdLoadCallback() {
                    override fun onAdLoaded(ad: InterstitialAd) {
                        interstitialAd = ad
                    }
                    override fun onAdFailedToLoad(err: LoadAdError) {
                        interstitialAd = null
                    }
                }
            )
        }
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
                        val token = "admob_rw_${System.currentTimeMillis()}"
                        dispatchToWeb(
                            callbackId,
                            """{"available":true,"rewardEarned":true,"status":"rewarded","token":"$token"}"""
                        )
                    } else {
                        // Strict rule: Closed before earning reward -> block VPN connection
                        dispatchToWeb(
                            callbackId,
                            """{"available":true,"rewardEarned":false,"status":"dismissed_no_reward"}"""
                        )
                    }
                }

                override fun onAdFailedToShowFullScreenContent(err: AdError) {
                    rewardedAd = null
                    preloadRewarded()
                    dispatchToWeb(callbackId, """{"available":false,"rewardEarned":false,"status":"unavailable"}""")
                }
            }

            ad.show(activity) {
                rewardEarned = true
            }
        }
    }

    @JavascriptInterface
    fun showInterstitialWithCooldown(callbackId: String) {
        mainHandler.post {
            val now = System.currentTimeMillis()
            if (lastInterstitialShownAt > 0L && now - lastInterstitialShownAt < AeroPulseAdUnits.INTERSTITIAL_COOLDOWN_MS) {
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

                override fun onAdFailedToShowFullScreenContent(err: AdError) {
                    interstitialAd = null
                    preloadInterstitial()
                    dispatchToWeb(callbackId, """{"shown":false,"status":"unavailable"}""")
                }
            }

            ad.show(activity)
        }
    }

    @JavascriptInterface
    fun startWireGuardTunnel(wgConfText: String) {
        val prepareIntent = VpnService.prepare(activity)
        if (prepareIntent != null) {
            onRequestVpnPermission(prepareIntent, wgConfText)
            return
        }
        bringTunnelUp(wgConfText)
    }

    fun bringTunnelUp(wgConfText: String) {
        ioExecutor.execute {
            try {
                val sanitizedConf = sanitizeExcludedApps(wgConfText)
                val parsedConfig = Config.parse(ByteArrayInputStream(sanitizedConf.toByteArray(Charsets.UTF_8)))
                val tunnel = object : Tunnel {
                    override fun getName() = "aeropulse0"
                    override fun onStateChange(newState: Tunnel.State) {
                        val isUp = newState == Tunnel.State.UP
                        mainHandler.post {
                            webView.evaluateJavascript("window.__onNativeVpnState && window.__onNativeVpnState($isUp);", null)
                        }
                    }
                }
                activeTunnel = tunnel
                goBackend.setState(tunnel, Tunnel.State.UP, parsedConfig)
            } catch (e: Exception) {
                mainHandler.post {
                    webView.evaluateJavascript("window.__onNativeVpnError && window.__onNativeVpnError('${e.message?.replace("'", "")}');", null)
                }
            }
        }
    }

    private fun sanitizeExcludedApps(wgConfText: String): String {
        val pm = activity.packageManager
        return wgConfText.lines().mapNotNull { line ->
            if (line.trim().startsWith("ExcludedApplications", ignoreCase = true)) {
                val value = line.substringAfter("=", "").trim()
                val installed = value.split(",")
                    .map { it.trim() }
                    .filter { pkg ->
                        pkg.isNotEmpty() && try {
                            pm.getPackageInfo(pkg, 0)
                            true
                        } catch (_: Exception) {
                            false
                        }
                    }
                if (installed.isNotEmpty()) "ExcludedApplications = ${installed.joinToString(", ")}" else null
            } else {
                line
            }
        }.joinToString("\n")
    }

    @JavascriptInterface
    fun stopWireGuardTunnel() {
        ioExecutor.execute {
            try {
                activeTunnel?.let { tunnel ->
                    goBackend.setState(tunnel, Tunnel.State.DOWN, null)
                }
                activeTunnel = null
            } catch (_: Exception) {
            }
        }
    }

    private fun dispatchToWeb(callbackId: String, jsonPayload: String) {
        mainHandler.post {
            webView.evaluateJavascript("window.__resolveAdMobCallback('$callbackId', $jsonPayload);", null)
        }
    }
}
