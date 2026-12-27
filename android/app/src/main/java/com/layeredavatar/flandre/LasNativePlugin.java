package com.layeredavatar.flandre;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Headers;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Custom Capacitor native plugin powering:
 * - CORS-free HTTP requests (OpenAI API / Custom TTS / LAN PC server proxy)
 * - Native Microsoft Edge-TTS neural voice synthesis
 * - Offline Android TextToSpeech fallback
 * - Native Android Speech Recognition
 * - Android SYSTEM_ALERT_WINDOW Floating Avatar Overlay Service
 */
@CapacitorPlugin(
        name = "LasNative",
        permissions = {
                @Permission(alias = "audio", strings = { Manifest.permission.RECORD_AUDIO }),
                @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
        }
)
public class LasNativePlugin extends Plugin {
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final OkHttpClient baseHttpClient = new OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(90, TimeUnit.SECONDS)
            .writeTimeout(90, TimeUnit.SECONDS)
            .build();
    private final ConcurrentHashMap<String, Call> inFlightCalls = new ConcurrentHashMap<>();
    private TextToSpeech systemTts;
    private volatile boolean ttsReady = false;

    @Override
    public void load() {
        super.load();
        systemTts = new TextToSpeech(getContext(), status -> {
            if (status == TextToSpeech.SUCCESS) {
                ttsReady = true;
                systemTts.setLanguage(Locale.SIMPLIFIED_CHINESE);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        for (Call c : inFlightCalls.values()) {
            try { c.cancel(); } catch (Throwable ignored) {}
        }
        inFlightCalls.clear();
        if (systemTts != null) {
            try {
                systemTts.stop();
                systemTts.shutdown();
            } catch (Throwable ignored) {}
        }
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void httpRequest(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("Missing url");
            return;
        }
        String method = call.getString("method", "GET").toUpperCase(Locale.US);
        JSObject headersObj = call.getObject("headers", new JSObject());
        String body = call.getString("body");
        boolean bodyIsBase64 = Boolean.TRUE.equals(call.getBoolean("bodyIsBase64", false));
        String responseType = call.getString("responseType", "text");
        int timeoutMs = call.getInt("timeoutMs", 90000);
        String requestId = call.getString("requestId");

        executor.execute(() -> {
            Call okCall = null;
            try {
                OkHttpClient client = baseHttpClient.newBuilder()
                        .connectTimeout(Math.min(timeoutMs, 30000), TimeUnit.MILLISECONDS)
                        .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .writeTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .build();

                Request.Builder rb = new Request.Builder().url(url);
                String contentType = "application/json; charset=utf-8";
                if (headersObj != null) {
                    Iterator<String> keys = headersObj.keys();
                    while (keys.hasNext()) {
                        String k = keys.next();
                        String v = headersObj.getString(k);
                        if (v != null) {
                            rb.header(k, v);
                            if (k.equalsIgnoreCase("content-type")) contentType = v;
                        }
                    }
                }

                if (method.equals("POST") || method.equals("PUT") || method.equals("PATCH") || method.equals("DELETE")) {
                    RequestBody reqBody;
                    if (bodyIsBase64 && body != null && !body.isEmpty()) {
                        reqBody = RequestBody.create(
                                Base64.decode(body, Base64.DEFAULT),
                                MediaType.parse(contentType)
                        );
                    } else {
                        reqBody = RequestBody.create(
                                body != null ? body : "",
                                MediaType.parse(contentType)
                        );
                    }
                    rb.method(method, reqBody);
                } else {
                    rb.method(method, null);
                }

                okCall = client.newCall(rb.build());
                if (requestId != null && !requestId.isEmpty()) {
                    inFlightCalls.put(requestId, okCall);
                }

                try (Response resp = okCall.execute()) {
                    JSObject resHeaders = new JSObject();
                    Headers hs = resp.headers();
                    for (int i = 0; i < hs.size(); i++) {
                        resHeaders.put(hs.name(i), hs.value(i));
                    }

                    ResponseBody rbBody = resp.body();
                    boolean asBase64 = "base64".equalsIgnoreCase(responseType);
                    String outBody = "";
                    if (rbBody != null) {
                        if (asBase64) {
                            outBody = Base64.encodeToString(rbBody.bytes(), Base64.NO_WRAP);
                        } else {
                            outBody = rbBody.string();
                        }
                    }

                    JSObject ret = new JSObject();
                    ret.put("status", resp.code());
                    ret.put("headers", resHeaders);
                    ret.put("body", outBody);
                    ret.put("isBase64", asBase64);
                    call.resolve(ret);
                }
            } catch (Throwable e) {
                if (okCall != null && okCall.isCanceled()) {
                    call.reject("Request aborted");
                } else {
                    call.reject("HTTP request failed: " + e.getMessage());
                }
            } finally {
                if (requestId != null && !requestId.isEmpty() && okCall != null) {
                    inFlightCalls.remove(requestId, okCall);
                }
            }
        });
    }

    @PluginMethod
    public void cancelHttpRequest(PluginCall call) {
        String requestId = call.getString("requestId", "");
        boolean canceled = false;
        if (!requestId.isEmpty()) {
            Call c = inFlightCalls.remove(requestId);
            if (c != null) {
                c.cancel();
                canceled = true;
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("canceled", canceled);
        call.resolve(ret);
    }

    @PluginMethod
    public void edgeTtsSynthesize(PluginCall call) {
        String text = call.getString("text", "");
        if (text.trim().isEmpty()) {
            call.reject("Empty TTS text");
            return;
        }
        String voice = call.getString("voice", "zh-CN-XiaoyiNeural");
        String rate = call.getString("rate", "+6%");
        String pitch = call.getString("pitch", "+8Hz");

        executor.execute(() -> {
            try {
                byte[] mp3 = EdgeTtsClient.synthesizeMp3(text, voice, rate, pitch);
                JSObject ret = new JSObject();
                ret.put("audioBase64", Base64.encodeToString(mp3, Base64.NO_WRAP));
                ret.put("contentType", "audio/mpeg");
                call.resolve(ret);
            } catch (Throwable e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Edge-TTS failed");
            }
        });
    }

    @PluginMethod
    public void systemTtsSpeak(PluginCall call) {
        String text = call.getString("text", "");
        String lang = call.getString("lang", "zh-CN");
        Float rateObj = call.getFloat("rate", 1.0f);
        Float pitchObj = call.getFloat("pitch", 1.0f);
        if (systemTts == null || !ttsReady || text.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        try {
            if (lang.startsWith("ja")) systemTts.setLanguage(Locale.JAPANESE);
            else if (lang.startsWith("en")) systemTts.setLanguage(Locale.US);
            else systemTts.setLanguage(Locale.SIMPLIFIED_CHINESE);

            float clampedRate = Math.max(0.5f, Math.min(2.0f, rateObj != null ? rateObj : 1.0f));
            float clampedPitch = Math.max(0.5f, Math.min(2.0f, pitchObj != null ? pitchObj : 1.0f));
            systemTts.setSpeechRate(clampedRate);
            systemTts.setPitch(clampedPitch);

            systemTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "las-" + System.currentTimeMillis());
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Throwable e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void systemTtsStop(PluginCall call) {
        if (systemTts != null) {
            try { systemTts.stop(); } catch (Throwable ignored) {}
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void startSpeechRecognition(PluginCall call) {
        if (getPermissionState("audio") != PermissionState.GRANTED) {
            requestPermissionForAlias("audio", call, "onAudioPermissionResult");
            return;
        }
        launchSpeechRecognition(call);
    }

    @PermissionCallback
    private void onAudioPermissionResult(PluginCall call) {
        if (getPermissionState("audio") == PermissionState.GRANTED) {
            launchSpeechRecognition(call);
        } else {
            call.reject("请先授予麦克风录音权限后再使用语音输入");
        }
    }

    private void launchSpeechRecognition(PluginCall call) {
        String lang = call.getString("lang", "zh-CN");
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "请对芙兰说话…");
        try {
            startActivityForResult(call, intent, "onSpeechResult");
        } catch (Throwable e) {
            call.reject("当前设备未安装系统语音识别服务，请安装 Google 语音服务或系统输入法语音组件后重试");
        }
    }

    @ActivityCallback
    private void onSpeechResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            String text = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
            JSObject ret = new JSObject();
            ret.put("text", text);
            call.resolve(ret);
        } else {
            call.reject("cancelled");
        }
    }

    @PluginMethod
    public void checkOverlayPermission(PluginCall call) {
        boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(getContext());
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(getContext())) {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void startFloatingAvatar(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(getContext())) {
            call.reject("请先授予悬浮窗权限");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onNotificationsPermissionResult");
            return;
        }
        launchFloatingAvatarService(call);
    }

    @PermissionCallback
    private void onNotificationsPermissionResult(PluginCall call) {
        // Proceed starting the overlay even if notification permission is declined
        launchFloatingAvatarService(call);
    }

    private void launchFloatingAvatarService(PluginCall call) {
        String model = call.getString("model", "flandre");
        int widthDp = call.getInt("widthDp", 156);
        float opacity = call.getFloat("opacity", 0.96f);

        Intent svc = new Intent(getContext(), FloatingAvatarService.class);
        svc.putExtra(FloatingAvatarService.EXTRA_MODEL, model);
        svc.putExtra(FloatingAvatarService.EXTRA_WIDTH_DP, widthDp);
        svc.putExtra(FloatingAvatarService.EXTRA_OPACITY, opacity);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(svc);
        } else {
            getContext().startService(svc);
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String filename = call.getString("filename");
        String content = call.getString("content");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        boolean isBase64 = Boolean.TRUE.equals(call.getBoolean("isBase64", false));

        if (filename == null || filename.trim().isEmpty() || content == null) {
            call.reject("Missing filename or content");
            return;
        }

        executor.execute(() -> {
            try {
                byte[] bytes = isBase64
                        ? Base64.decode(content, Base64.DEFAULT)
                        : content.getBytes(StandardCharsets.UTF_8);

                String safeName = filename.trim().replaceAll("[\\\\/:*?\"<>|]", "_");
                String savedPath;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/LayeredAvatarStudio");

                    ContentResolver resolver = getContext().getContentResolver();
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new IllegalStateException("无法创建下载文件");
                    try (OutputStream os = resolver.openOutputStream(uri)) {
                        if (os == null) throw new IllegalStateException("无法打开输出流");
                        os.write(bytes);
                        os.flush();
                    }
                    savedPath = "Download/LayeredAvatarStudio/" + safeName;
                } else {
                    File dir = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "LayeredAvatarStudio");
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new IllegalStateException("无法创建下载目录");
                    }
                    File outFile = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    savedPath = outFile.getAbsolutePath();
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("path", savedPath);
                call.resolve(ret);
            } catch (Throwable e) {
                call.reject("保存文件失败: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void stopFloatingAvatar(PluginCall call) {
        Intent svc = new Intent(getContext(), FloatingAvatarService.class);
        getContext().stopService(svc);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void isFloatingAvatarRunning(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("running", FloatingAvatarService.isRunning());
        call.resolve(ret);
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            ret.put("versionName", pi.versionName != null ? pi.versionName : "1.0");
            ret.put("versionCode", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? pi.getLongVersionCode() : pi.versionCode);
        } catch (Throwable ignored) {
            ret.put("versionName", "1.0");
            ret.put("versionCode", 1);
        }
        ret.put("platform", "android");
        call.resolve(ret);
    }
}
