package com.layeredavatar.flandre;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.util.DisplayMetrics;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.webkit.WebViewAssetLoader;

/**
 * Android Desktop Floating Pet Overlay Service (SYSTEM_ALERT_WINDOW).
 * Renders Flandre's live WebGL2 layered avatar on a transparent floating window
 * above other apps, with smooth touch drag, quick return-to-app, and one-tap close.
 */
public class FloatingAvatarService extends Service {
    public static final String EXTRA_MODEL = "model";
    public static final String EXTRA_WIDTH_DP = "widthDp";
    public static final String EXTRA_OPACITY = "opacity";
    private static final String CHANNEL_ID = "flandre_floating_pet";
    private static final int NOTIFICATION_ID = 49501;

    private static volatile boolean running = false;

    private WindowManager windowManager;
    private FrameLayout rootView;
    private WebView webView;
    private WindowManager.LayoutParams layoutParams;

    public static boolean isRunning() {
        return running;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        startAsForeground();
    }

    private void startAsForeground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "芙兰桌面悬浮窗",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("保持芙兰朵露 Live2D 悬浮桌宠运行");
            nm.createNotificationChannel(ch);
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                this,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notif = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("芙兰朵露正在桌面陪伴你")
                .setContentText("点击返回完整互动界面")
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(pi)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notif);
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String model = intent != null && intent.getStringExtra(EXTRA_MODEL) != null
                ? intent.getStringExtra(EXTRA_MODEL) : "flandre";
        int widthDp = intent != null ? intent.getIntExtra(EXTRA_WIDTH_DP, 156) : 156;
        float opacity = intent != null ? intent.getFloatExtra(EXTRA_OPACITY, 0.96f) : 0.96f;

        if (rootView != null) {
            removeOverlayView();
        }

        float density = getResources().getDisplayMetrics().density;
        int widthPx = Math.round(Math.max(100, Math.min(280, widthDp)) * density);
        int heightPx = Math.round(widthPx * 1.38f);

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        layoutParams = new WindowManager.LayoutParams(
                widthPx,
                heightPx,
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
        );
        layoutParams.gravity = Gravity.TOP | Gravity.START;
        layoutParams.x = Math.round(16 * density);
        layoutParams.y = Math.round(140 * density);
        layoutParams.alpha = Math.max(0.4f, Math.min(1.0f, opacity));

        rootView = new FrameLayout(this);
        rootView.setBackgroundColor(Color.TRANSPARENT);

        // Local asset loader serving bundled dist/ from assets/public on https://localhost/
        final WebViewAssetLoader.AssetsPathHandler delegate = new WebViewAssetLoader.AssetsPathHandler(this);
        WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .setDomain("localhost")
                .addPathHandler("/", path -> {
                    String clean = (path == null || path.isEmpty()) ? "index.html" : path;
                    return delegate.handle("public/" + clean);
                })
                .build();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.TRANSPARENT);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new WebViewClient() {
            @Nullable
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }
        });

        FrameLayout.LayoutParams wvLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        );
        rootView.addView(webView, wvLp);

        // Sleek floating top bar: drag handle + open app + close
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
        int pad = Math.round(4 * density);
        bar.setPadding(pad, pad, pad, pad);

        TextView homeBtn = createPillButton("🏠", density);
        homeBtn.setOnClickListener(v -> {
            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(openIntent);
        });

        TextView closeBtn = createPillButton("✕", density);
        closeBtn.setOnClickListener(v -> stopSelf());

        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                Math.round(36 * density),
                Math.round(36 * density)
        );
        btnLp.setMarginStart(Math.round(6 * density));
        bar.addView(homeBtn, btnLp);
        bar.addView(closeBtn, btnLp);

        FrameLayout.LayoutParams barLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.END
        );
        rootView.addView(bar, barLp);

        // Double-tap to return to MainActivity + smooth drag-to-move with screen bounds clamping
        final GestureDetector gestureDetector = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onDoubleTap(MotionEvent e) {
                Intent openIntent = new Intent(FloatingAvatarService.this, MainActivity.class);
                openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(openIntent);
                return true;
            }
        });

        webView.setOnTouchListener(new View.OnTouchListener() {
            private int startX, startY;
            private float touchX, touchY;
            private boolean dragging = false;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                gestureDetector.onTouchEvent(event);
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        startX = layoutParams.x;
                        startY = layoutParams.y;
                        touchX = event.getRawX();
                        touchY = event.getRawY();
                        dragging = false;
                        return false;
                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - touchX;
                        float dy = event.getRawY() - touchY;
                        if (!dragging && Math.hypot(dx, dy) > 8 * density) {
                            dragging = true;
                        }
                        if (dragging && windowManager != null && rootView != null) {
                            DisplayMetrics dm = getResources().getDisplayMetrics();
                            int minVisibleX = Math.round(layoutParams.width * 0.3f);
                            int minVisibleY = Math.round(layoutParams.height * 0.3f);
                            int nextX = startX + Math.round(dx);
                            int nextY = startY + Math.round(dy);
                            layoutParams.x = Math.max(minVisibleX - layoutParams.width, Math.min(dm.widthPixels - minVisibleX, nextX));
                            layoutParams.y = Math.max(minVisibleY - layoutParams.height, Math.min(dm.heightPixels - minVisibleY, nextY));
                            windowManager.updateViewLayout(rootView, layoutParams);
                            return true;
                        }
                        return false;
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        if (dragging) {
                            dragging = false;
                            return true;
                        }
                        return false;
                    default:
                        return false;
                }
            }
        });

        windowManager.addView(rootView, layoutParams);

        String url = "https://localhost/?model=" + Uri.encode(model)
                + "&overlay=1&bg=none&ui=0&chat=0&caption=0&talk=0";
        webView.loadUrl(url);

        return START_STICKY;
    }

    private TextView createPillButton(String text, float density) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextSize(14f);
        tv.setTextColor(Color.WHITE);
        tv.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(0xBB1C1424);
        bg.setStroke(Math.max(1, Math.round(1 * density)), 0x55FFD6E0);
        tv.setBackground(bg);
        tv.setElevation(4 * density);
        return tv;
    }

    private void removeOverlayView() {
        try {
            if (webView != null) {
                webView.stopLoading();
                webView.destroy();
                webView = null;
            }
        } catch (Throwable ignored) {}
        try {
            if (rootView != null && windowManager != null) {
                windowManager.removeView(rootView);
                rootView = null;
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onDestroy() {
        running = false;
        removeOverlayView();
        super.onDestroy();
    }
}
