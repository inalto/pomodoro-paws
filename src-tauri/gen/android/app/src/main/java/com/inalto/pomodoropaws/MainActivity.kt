package com.inalto.pomodoropaws

import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    leaveRunningOnLastBack()
    keepPageClearOfSystemBars()
    paintSystemBars(if (systemIsDark()) DARK_BACKGROUND else LIGHT_BACKGROUND)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    followThemeColor(webView)
  }

  /**
   * Back with no page left to go back to sends the app to the background, as Android 12+
   * does for the first screen of an app, instead of closing it. Closing ended the process
   * (the Tauri event loop exits with the last activity) and libc printed "FORTIFY:
   * pthread_mutex_lock called on a destroyed mutex" during that teardown; a timer is also
   * better kept warm. Registered before any plugin, so it is the last callback asked: the
   * app plugin still goes back through the page history first.
   */
  private fun leaveRunningOnLastBack() {
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        moveTaskToBack(true)
      }
    })
  }

  /**
   * Edge to edge (on by default here, forced from Android 15) the window runs under the
   * status bar, the gesture bar or navigation buttons, a camera cutout and the keyboard,
   * but the Android WebView reports `env(safe-area-inset-*)` as 0 (seen with WebView 133
   * on Android 16), so the safe-area CSS of the interface cannot help: the header went
   * under the status bar and the bottom navigation under the gesture bar. The page is laid
   * out inside those insets instead; the strips behind the bars are painted with the
   * page background (see [followThemeColor]). The keyboard is part of the bottom inset,
   * so a text field near the bottom stays visible while typing.
   */
  private fun keepPageClearOfSystemBars() {
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val clear = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(clear.left, clear.top, clear.right, clear.bottom)
      // Taken here: the WebView must not lay its page out under the bars a second time.
      WindowInsetsCompat.CONSUMED
    }
  }

  /**
   * The interface keeps `<meta name="theme-color">` equal to its background (light, dark,
   * the colour of the phase); a script added before every page reports each change, so
   * the strips behind the system bars always match the page and their icons stay legible.
   */
  private fun followThemeColor(webView: WebView) {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
      !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
    ) {
      return
    }
    val pageOrigin = setOf("http://tauri.localhost", "https://tauri.localhost")
    WebViewCompat.addWebMessageListener(webView, BAR_COLOR_CHANNEL, pageOrigin) { _, message, _, isMainFrame, _ ->
      val color = message.data?.let(::parseColor)
      if (isMainFrame && color != null) paintSystemBars(color)
    }
    WebViewCompat.addDocumentStartJavaScript(webView, REPORT_THEME_COLOR, pageOrigin)
  }

  private fun paintSystemBars(color: Int) {
    findViewById<View>(android.R.id.content).setBackgroundColor(color)
    val lightBackground = ColorUtils.calculateLuminance(color) > 0.5
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = lightBackground
      isAppearanceLightNavigationBars = lightBackground
    }
  }

  private fun systemIsDark(): Boolean =
    resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

  private fun parseColor(value: String): Int? =
    try {
      Color.parseColor(value.trim())
    } catch (_: IllegalArgumentException) {
      null
    }

  private companion object {
    /** `--bg` of src/styles/tokens.css, until the page reports its own. */
    val LIGHT_BACKGROUND = Color.parseColor("#fbf3e6")
    val DARK_BACKGROUND = Color.parseColor("#241f1b")

    const val BAR_COLOR_CHANNEL = "pawsSystemBars"

    val REPORT_THEME_COLOR = """
      (() => {
        const channel = window.$BAR_COLOR_CHANNEL;
        if (!channel || window.top !== window) return;
        let sent = '';
        const report = () => {
          const meta = document.querySelector('meta[name="theme-color"]');
          const color = meta ? meta.content.trim() : '';
          if (color !== '' && color !== sent) {
            sent = color;
            channel.postMessage(color);
          }
        };
        const start = () => {
          report();
          new MutationObserver(report).observe(document.head, {
            subtree: true, childList: true, attributes: true, attributeFilter: ['content'],
          });
        };
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', start, { once: true });
        } else {
          start();
        }
      })();
    """.trimIndent()
  }
}
