package com.bratney.nimbo

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Bundle
import android.provider.MediaStore
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Base64
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.Toast
import org.json.JSONObject

/**
 * Nimbo para Android: muestra la web del servidor y aporta reconocimiento de voz nativo
 * (el WebView no soporta la Web Speech API), guardado de archivos y pantalla siempre encendida.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private var recognizer: SpeechRecognizer? = null
    private var listening = false
    private var lang = "es-ES"
    private val prefs by lazy { getSharedPreferences("nimbo", MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0B1020"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.userAgentString = settings.userAgentString + " NimboAndroid/1.0"
            addJavascriptInterface(Bridge(), "NimboAndroid")
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
                    if (req.isForMainFrame) {
                        Toast.makeText(this@MainActivity, "No se puede conectar con el servidor", Toast.LENGTH_LONG).show()
                        askServer()
                    }
                }
            }
        }
        setContentView(web)
        val url = prefs.getString("server", null) ?: BuildConfig.DEFAULT_SERVER
        if (url.isBlank()) askServer() else web.loadUrl(url)
    }

    private fun askServer() {
        val input = EditText(this).apply {
            hint = "https://tu-servidor/nimbo/"
            setText(prefs.getString("server", BuildConfig.DEFAULT_SERVER))
            setSingleLine()
        }
        AlertDialog.Builder(this)
            .setTitle("Servidor de Nimbo")
            .setMessage("Dirección donde corre el servidor (por ejemplo tu URL de Tailscale).")
            .setView(input)
            .setCancelable(false)
            .setPositiveButton("Conectar") { _, _ ->
                var u = input.text.toString().trim()
                if (!u.startsWith("http")) u = "https://$u"
                if (!u.endsWith("/")) u += "/"
                prefs.edit().putString("server", u).apply()
                web.loadUrl(u)
            }
            .show()
    }

    // ───────── Puente JavaScript (window.NimboAndroid)
    inner class Bridge {
        @JavascriptInterface fun startListening(language: String) = runOnUiThread { lang = language; start() }
        @JavascriptInterface fun stopListening() = runOnUiThread { stop() }
        @JavascriptInterface fun changeServer() = runOnUiThread { askServer() }
        @JavascriptInterface fun saveFile(name: String, dataUrl: String) = runOnUiThread { save(name, dataUrl) }
    }

    private fun js(code: String) = web.post { web.evaluateJavascript(code, null) }
    private fun emit(text: String, final: Boolean) = js("window.nimboSpeech && window.nimboSpeech(${JSONObject.quote(text)}, $final)")

    // ───────── Voz
    private fun start() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1); return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            Toast.makeText(this, "Este móvil no tiene reconocimiento de voz (instala la app de Google)", Toast.LENGTH_LONG).show(); return
        }
        listening = true
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this).apply { setRecognitionListener(listener) }
        }
        listen()
    }

    private fun listen() {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
        }
        try { recognizer?.startListening(intent) } catch (_: Exception) { }
    }

    private fun stop() {
        listening = false
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        recognizer?.cancel()
    }

    private val listener = object : RecognitionListener {
        override fun onResults(results: Bundle) {
            results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { emit(it, true) }
            if (listening) listen()
        }
        override fun onPartialResults(partial: Bundle) {
            partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.takeIf { it.isNotBlank() }?.let { emit(it, false) }
        }
        override fun onError(error: Int) {
            if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                js("window.nimboSpeechState && window.nimboSpeechState('error-permission')"); stop(); return
            }
            // silencio, timeout o servicio ocupado: seguimos escuchando
            if (listening) web.postDelayed({ if (listening) listen() }, if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) 400 else 120)
        }
        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) start()
        else js("window.nimboSpeechState && window.nimboSpeechState('error-permission')")
    }

    // ───────── Exportar a Descargas
    private fun save(name: String, dataUrl: String) {
        try {
            val bytes = Base64.decode(dataUrl.substringAfter(","), Base64.DEFAULT)
            val mime = dataUrl.substringAfter("data:").substringBefore(";").ifBlank { "application/octet-stream" }
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
            }
            val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return
            contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
            Toast.makeText(this, "Guardado en Descargas: $name", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "No se pudo guardar: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { if (web.canGoBack()) web.goBack() else super.onBackPressed() }

    override fun onDestroy() { recognizer?.destroy(); web.destroy(); super.onDestroy() }
}
