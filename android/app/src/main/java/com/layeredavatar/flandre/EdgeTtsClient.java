package com.layeredavatar.flandre;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * Native Microsoft Edge TTS WebSocket client for Android.
 * Implements Sec-MS-GEC token generation and Edge-TTS binary audio framing
 * so Chinese/Japanese/English neural voices work free and CORS-free on device.
 */
public final class EdgeTtsClient {
    private static final String TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
    public static final String DEFAULT_CHROMIUM_FULL_VERSION = "132.0.2957.127";
    private static volatile String chromiumFullVersion = DEFAULT_CHROMIUM_FULL_VERSION;
    private static final long WIN_EPOCH_OFFSET_SEC = 11644473600L;

    public static void setChromiumFullVersion(String version) {
        if (version != null && !version.trim().isEmpty()) {
            chromiumFullVersion = version.trim();
        }
    }

    public static String getChromiumFullVersion() {
        return chromiumFullVersion;
    }

    private static String extractMajorVersion(String fullVersion) {
        int dot = fullVersion.indexOf('.');
        return dot > 0 ? fullVersion.substring(0, dot) : fullVersion;
    }

    private static final OkHttpClient WS_CLIENT = new OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build();

    private EdgeTtsClient() {}

    private static String generateSecMsGec() throws Exception {
        long unixSec = System.currentTimeMillis() / 1000L;
        long ticks = unixSec + WIN_EPOCH_OFFSET_SEC;
        ticks -= (ticks % 300L);
        long fileTimeTicks = ticks * 10_000_000L;
        String strToHash = fileTimeTicks + TRUSTED_CLIENT_TOKEN;

        MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
        byte[] digest = sha256.digest(strToHash.getBytes(StandardCharsets.US_ASCII));
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(String.format(Locale.US, "%02X", b));
        }
        return sb.toString();
    }

    private static String escapeXml(String s) {
        return s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&apos;");
    }

    private static String rfc1123Now() {
        SimpleDateFormat fmt = new SimpleDateFormat("EEE MMM dd yyyy HH:mm:ss 'GMT+0000 (Coordinated Universal Time)'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return fmt.format(new Date());
    }

    public static byte[] synthesizeMp3(String text, String voice, String rate, String pitch) throws Exception {
        return synthesizeMp3(text, voice, rate, pitch, null);
    }

    public static byte[] synthesizeMp3(
            String text,
            String voice,
            String rate,
            String pitch,
            String chromiumVersionOverride
    ) throws Exception {
        String cleanVoice = (voice == null || voice.trim().isEmpty()) ? "zh-CN-XiaoyiNeural" : voice.trim();
        String cleanRate = (rate == null || rate.trim().isEmpty()) ? "+6%" : rate.trim();
        String cleanPitch = (pitch == null || pitch.trim().isEmpty()) ? "+8Hz" : pitch.trim();
        String effectiveChromiumVer = (chromiumVersionOverride != null && !chromiumVersionOverride.trim().isEmpty())
                ? chromiumVersionOverride.trim()
                : chromiumFullVersion;
        String gecVersion = "1-" + effectiveChromiumVer;
        String majorVer = extractMajorVersion(effectiveChromiumVer);
        String reqId = UUID.randomUUID().toString().replace("-", "");
        String gec = generateSecMsGec();

        String wsUrl = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1"
                + "?TrustedClientToken=" + TRUSTED_CLIENT_TOKEN
                + "&Sec-MS-GEC=" + gec
                + "&Sec-MS-GEC-Version=" + gecVersion
                + "&ConnectionId=" + reqId;

        Request request = new Request.Builder()
                .url(wsUrl)
                .header("Origin", "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold")
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + majorVer + ".0.0.0 Safari/537.36 Edg/" + majorVer + ".0.0.0")
                .header("Pragma", "no-cache")
                .header("Cache-Control", "no-cache")
                .build();

        ByteArrayOutputStream audioOut = new ByteArrayOutputStream();
        CountDownLatch latch = new CountDownLatch(1);
        AtomicReference<Throwable> errorRef = new AtomicReference<>();

        WebSocket ws = WS_CLIENT.newWebSocket(request, new WebSocketListener() {
            @Override
            public void onOpen(WebSocket webSocket, Response response) {
                String ts = rfc1123Now();
                String configMsg = "X-Timestamp:" + ts + "\r\n"
                        + "Content-Type:application/json; charset=utf-8\r\n"
                        + "Path:speech.config\r\n\r\n"
                        + "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{"
                        + "\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"},"
                        + "\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}";
                webSocket.send(configMsg);

                String ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'>"
                        + "<voice name='" + escapeXml(cleanVoice) + "'>"
                        + "<prosody pitch='" + escapeXml(cleanPitch) + "' rate='" + escapeXml(cleanRate) + "' volume='+0%'>"
                        + escapeXml(text)
                        + "</prosody></voice></speak>";

                String ssmlMsg = "X-RequestId:" + reqId + "\r\n"
                        + "Content-Type:application/ssml+xml\r\n"
                        + "X-Timestamp:" + ts + "\r\n"
                        + "Path:ssml\r\n\r\n"
                        + ssml;
                webSocket.send(ssmlMsg);
            }

            @Override
            public void onMessage(WebSocket webSocket, String msg) {
                if (msg != null && msg.contains("Path:turn.end")) {
                    webSocket.close(1000, "done");
                    latch.countDown();
                }
            }

            @Override
            public void onMessage(WebSocket webSocket, ByteString bytes) {
                byte[] data = bytes.toByteArray();
                if (data.length < 2) return;
                int headerLen = ((data[0] & 0xFF) << 8) | (data[1] & 0xFF);
                int audioStart = 2 + headerLen;
                if (audioStart < data.length) {
                    String header = new String(data, 2, headerLen, StandardCharsets.UTF_8);
                    if (header.contains("Path:audio")) {
                        synchronized (audioOut) {
                            audioOut.write(data, audioStart, data.length - audioStart);
                        }
                    }
                }
            }

            @Override
            public void onFailure(WebSocket webSocket, Throwable t, Response response) {
                errorRef.compareAndSet(null, t != null ? t : new RuntimeException("Edge-TTS WebSocket failed"));
                latch.countDown();
            }

            @Override
            public void onClosed(WebSocket webSocket, int code, String reason) {
                latch.countDown();
            }
        });

        boolean finished = latch.await(25, TimeUnit.SECONDS);
        if (!finished) {
            ws.cancel();
            throw new RuntimeException("Edge-TTS 合成超时，请检查网络连接");
        }
        Throwable err = errorRef.get();
        if (err != null && audioOut.size() == 0) {
            throw new RuntimeException("Edge-TTS 连接失败: " + err.getMessage(), err);
        }
        byte[] result = audioOut.toByteArray();
        if (result.length == 0) {
            throw new RuntimeException("Edge-TTS 未返回音频数据");
        }
        return result;
    }
}
