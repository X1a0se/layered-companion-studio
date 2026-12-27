// Mobile-dedicated Settings Modal:
// 1. TTS Engine (Edge-TTS free / Custom OpenAI-compatible TTS / Android System TTS fallback)
// 2. Runtime Mode (Standalone Mobile vs Remote LAN PC Server)
// 3. Android Floating Window Pet (Permission check, size, opacity, start/stop)
import { useEffect, useState } from 'react';
import { isNativeAndroid, LasNative } from './native-plugin';
import type { MobileConnectionConfig, MobileTtsConfig, MobileTtsProvider } from './storage';

interface MobileSettingsModalProps {
  open: boolean;
  model: string;
  onClose: () => void;
  onConnectionChanged?: () => void;
}

type TabKey = 'tts' | 'overlay' | 'connection';

export function MobileSettingsModal({ open, model, onClose, onConnectionChanged }: MobileSettingsModalProps) {
  const [tab, setTab] = useState<TabKey>('tts');
  const [ttsProvider, setTtsProvider] = useState<MobileTtsProvider>('edge');
  const [ttsBaseUrl, setTtsBaseUrl] = useState('');
  const [ttsApiKey, setTtsApiKey] = useState('');
  const [ttsModel, setTtsModel] = useState('tts-1');
  const [ttsVoice, setTtsVoice] = useState('alloy');
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [fallbackSys, setFallbackSys] = useState(true);

  const [connMode, setConnMode] = useState<'local' | 'remote'>('local');
  const [remoteUrl, setRemoteUrl] = useState('http://192.168.1.100:5183');

  const [overlayGranted, setOverlayGranted] = useState(false);
  const [overlayRunning, setOverlayRunning] = useState(false);
  const [overlaySize, setOverlaySize] = useState(156);
  const [overlayOpacity, setOverlayOpacity] = useState(0.96);

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const nativeAndroid = isNativeAndroid();

  useEffect(() => {
    if (!open) return;
    setError(null);
    setStatus(null);
    fetch('/__mobile/config')
      .then(r => (r.ok ? r.json() : null))
      .then((d: { tts?: MobileTtsConfig; connection?: MobileConnectionConfig } | null) => {
        if (!d) return;
        if (d.tts) {
          setTtsProvider(d.tts.provider);
          setTtsBaseUrl(d.tts.openaiTts.baseUrl || '');
          setTtsApiKey(d.tts.openaiTts.apiKey || '');
          setTtsModel(d.tts.openaiTts.model || 'tts-1');
          setTtsVoice(d.tts.openaiTts.voice || 'alloy');
          setTtsSpeed(d.tts.openaiTts.speed || 1.0);
          setFallbackSys(d.tts.fallbackToSystemTts !== false);
        }
        if (d.connection) {
          setConnMode(d.connection.mode);
          if (d.connection.remoteUrl) setRemoteUrl(d.connection.remoteUrl);
        }
      })
      .catch(() => {});

    const refreshOverlayStatus = () => {
      void Promise.all([
        LasNative.checkOverlayPermission().then(r => setOverlayGranted(Boolean(r.granted))).catch(() => {}),
        LasNative.isFloatingAvatarRunning().then(r => setOverlayRunning(Boolean(r.running))).catch(() => {}),
      ]);
    };

    if (!nativeAndroid) return;
    refreshOverlayStatus();

    let removeListener: (() => void) | null = null;
    void import('@capacitor/app')
      .then(({ App }) => {
        void App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) refreshOverlayStatus();
        }).then(handle => {
          removeListener = () => { void handle.remove(); };
        });
      })
      .catch(() => {});

    return () => {
      removeListener?.();
    };
  }, [open, nativeAndroid]);

  if (!open) return null;

  const saveAll = async (notifyReload = false) => {
    setBusy(true);
    setError(null);
    setStatus('正在保存配置…');
    try {
      const r = await fetch('/__mobile/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({
          tts: {
            provider: ttsProvider,
            openaiTts: {
              baseUrl: ttsBaseUrl.trim(),
              apiKey: ttsApiKey.trim(),
              model: ttsModel.trim() || 'tts-1',
              voice: ttsVoice.trim() || 'alloy',
              speed: ttsSpeed,
            },
            fallbackToSystemTts: fallbackSys,
          },
          connection: {
            mode: connMode,
            remoteUrl: remoteUrl.trim().replace(/\/+$/, ''),
          },
        }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setStatus('✅ 设置已保存');
      if (notifyReload) onConnectionChanged?.();
    } catch (e) {
      setError((e as Error).message || '保存失败');
    } finally {
      setBusy(false);
    }
  };

  const previewTts = async () => {
    setBusy(true);
    setError(null);
    setStatus('正在合成试听语音…');
    try {
      await saveAll(false);
      const r = await fetch(`/__persona/${model}/preview-voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({
          text: '（开心地扑扇着七彩水晶翅膀）哥哥，声音听得清楚吗？芙兰现在就在手机里陪着你哦！',
          expression: 'smile',
          motion: 'flutter',
        }),
      });
      const d = await r.json().catch(() => ({})) as { ok?: boolean; error?: string; warning?: string };
      if (!r.ok || !d.ok) throw new Error(d.error || '试听失败');
      setStatus(d.warning ? `已播放（${d.warning}）` : '🔊 正在播放试听语音');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const testRemoteConnection = async () => {
    const clean = remoteUrl.trim().replace(/\/+$/, '');
    if (!clean) { setError('请先填写局域网电脑服务端地址'); return; }
    setBusy(true);
    setError(null);
    setStatus(`正在测试连接 ${clean} …`);
    try {
      const target = `${clean}/models/index.json`;
      if (nativeAndroid) {
        const res = await LasNative.httpRequest({ url: target, method: 'GET', timeoutMs: 8000 });
        if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
        const list = JSON.parse(res.body) as string[];
        setStatus(`✅ 连接成功！电脑端已安装 ${list.length} 个模型：${list.join(', ')}`);
      } else {
        const res = await fetch(target);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setStatus('✅ 连接成功！');
      }
    } catch (e) {
      setError(
        `连接失败：${(e as Error).message}。请排查：① 手机与电脑在同一 Wi-Fi；② 电脑端使用 --host 0.0.0.0 启动；③ 防火墙放行对应端口且地址/端口填写正确。`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOverlay = async () => {
    if (!nativeAndroid) {
      setError('桌面悬浮窗仅在 Android 真机 APK 中可用');
      return;
    }
    setError(null);
    await LasNative.requestOverlayPermission().catch(() => {});
    setStatus('请在系统设置中授予「显示在其他应用上层」权限，返回本页面后将自动检测');
  };

  const handleToggleOverlay = async () => {
    if (!nativeAndroid) {
      setError('桌面悬浮窗仅在 Android 真机 APK 中可用');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (overlayRunning) {
        await LasNative.stopFloatingAvatar();
        setOverlayRunning(false);
        setStatus('已关闭桌面悬浮窗');
      } else {
        const perm = await LasNative.checkOverlayPermission();
        setOverlayGranted(perm.granted);
        if (!perm.granted) {
          await LasNative.requestOverlayPermission();
          setStatus('请先开启悬浮窗权限后再点击启动');
          return;
        }
        await LasNative.startFloatingAvatar({
          model,
          widthDp: overlaySize,
          opacity: overlayOpacity,
        });
        setOverlayRunning(true);
        setStatus('✨ 芙兰悬浮窗已启动！可自由拖动，双击回到主界面');
      }
    } catch (e) {
      setError((e as Error).message || '悬浮窗操作失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="las-modal-backdrop" onClick={onClose} onPointerDown={e => e.stopPropagation()}>
      <div className="las-modal-card las-mobile-settings-modal" onClick={e => e.stopPropagation()}>
        <div className="las-modal-head">
          <div>
            <h2>📱 手机端增强设置</h2>
            <p className="las-modal-sub">语音引擎 · 桌面悬浮窗 · 局域网电脑联机</p>
          </div>
          <button type="button" className="las-modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="las-tabs">
          <button type="button" className={tab === 'tts' ? 'on' : ''} onClick={() => setTab('tts')}>
            🔊 语音引擎
          </button>
          <button type="button" className={tab === 'overlay' ? 'on' : ''} onClick={() => setTab('overlay')}>
            🪟 桌面悬浮窗
          </button>
          <button type="button" className={tab === 'connection' ? 'on' : ''} onClick={() => setTab('connection')}>
            🌐 联机模式
          </button>
        </div>

        <div className="las-modal-body">
          {tab === 'tts' && (
            <div className="las-form-stack">
              <div className="las-field">
                <label>语音合成引擎</label>
                <div className="las-seg-group">
                  <button
                    type="button"
                    className={ttsProvider === 'edge' ? 'on' : ''}
                    onClick={() => setTtsProvider('edge')}
                  >
                    Edge-TTS（免费推荐）
                  </button>
                  <button
                    type="button"
                    className={ttsProvider === 'openai-tts' ? 'on' : ''}
                    onClick={() => setTtsProvider('openai-tts')}
                  >
                    自定义 TTS API
                  </button>
                  <button
                    type="button"
                    className={ttsProvider === 'system' ? 'on' : ''}
                    onClick={() => setTtsProvider('system')}
                  >
                    系统离线语音
                  </button>
                </div>
                <p className="las-desc">
                  {ttsProvider === 'edge' && '内置微软 Edge-TTS 神经网络中文/日文/英文声线，免费免 Key，并自带连续元音口型同步。'}
                  {ttsProvider === 'openai-tts' && '支持 OpenAI /v1/audio/speech、GPT-SoVITS、Fish Audio 等兼容接口，同样支持元音口型同步。'}
                  {ttsProvider === 'system' && '完全离线使用 Android 系统内置语音引擎（无需网络）。'}
                </p>
              </div>

              {ttsProvider === 'openai-tts' && (
                <>
                  <div className="las-field">
                    <label>TTS Base URL</label>
                    <input
                      type="url"
                      value={ttsBaseUrl}
                      onChange={e => setTtsBaseUrl(e.target.value)}
                      placeholder="https://api.openai.com/v1 或自建地址"
                    />
                  </div>
                  <div className="las-field">
                    <label>TTS API Key（可选）</label>
                    <input
                      type="password"
                      value={ttsApiKey}
                      onChange={e => setTtsApiKey(e.target.value)}
                      placeholder="sk-..."
                    />
                  </div>
                  <div className="las-field-row">
                    <div className="las-field">
                      <label>Model</label>
                      <input value={ttsModel} onChange={e => setTtsModel(e.target.value)} placeholder="tts-1" />
                    </div>
                    <div className="las-field">
                      <label>Voice</label>
                      <input value={ttsVoice} onChange={e => setTtsVoice(e.target.value)} placeholder="alloy" />
                    </div>
                  </div>
                  <div className="las-field">
                    <label>语速 ({ttsSpeed.toFixed(2)}x)</label>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={ttsSpeed}
                      onChange={e => setTtsSpeed(Number(e.target.value))}
                    />
                  </div>
                </>
              )}

              <label className="las-check-row">
                <input
                  type="checkbox"
                  checked={fallbackSys}
                  onChange={e => setFallbackSys(e.target.checked)}
                />
                <span>网络异常时自动降级到 Android 系统离线语音</span>
              </label>

              <div className="las-action-row">
                <button type="button" className="las-btn-secondary" disabled={busy} onClick={() => void previewTts()}>
                  🔊 保存并试听
                </button>
                <button type="button" className="las-btn-primary" disabled={busy} onClick={() => void saveAll(false)}>
                  💾 保存语音设置
                </button>
              </div>
            </div>
          )}

          {tab === 'overlay' && (
            <div className="las-form-stack">
              <div className="las-card-info">
                <div className="las-card-title">✨ 芙兰桌面悬浮窗桌宠</div>
                <p className="las-desc">
                  开启后，缩小版的透明底 Live2D 芙兰会悬浮在手机桌面和其他 App 上方，随时眨眼晃动、点击互动，拖动可随意移动位置，双击或点右上角图标回到完整界面。
                </p>
                <div className="las-perm-row">
                  <span>悬浮窗权限：{nativeAndroid ? (overlayGranted ? '✅ 已授予' : '⚠️ 未授予') : '仅 Android APK 可用'}</span>
                  {nativeAndroid && !overlayGranted && (
                    <button type="button" className="mini" onClick={() => void handleRequestOverlay()}>
                      去授权
                    </button>
                  )}
                </div>
              </div>

              <div className="las-field">
                <label>悬浮窗宽度 ({overlaySize} dp)</label>
                <input
                  type="range"
                  min={110}
                  max={240}
                  step={6}
                  value={overlaySize}
                  onChange={e => setOverlaySize(Number(e.target.value))}
                />
              </div>

              <div className="las-field">
                <label>悬浮窗不透明度 ({Math.round(overlayOpacity * 100)}%)</label>
                <input
                  type="range"
                  min={0.45}
                  max={1.0}
                  step={0.05}
                  value={overlayOpacity}
                  onChange={e => setOverlayOpacity(Number(e.target.value))}
                />
              </div>

              <div className="las-action-row">
                <button
                  type="button"
                  className={overlayRunning ? 'las-btn-secondary las-btn-danger' : 'las-btn-primary'}
                  disabled={busy}
                  onClick={() => void handleToggleOverlay()}
                >
                  {overlayRunning ? '⏹ 关闭桌面悬浮窗' : '🪟 一键开启芙兰悬浮窗'}
                </button>
              </div>
            </div>
          )}

          {tab === 'connection' && (
            <div className="las-form-stack">
              <div className="las-field">
                <label>运行模式</label>
                <div className="las-seg-group">
                  <button
                    type="button"
                    className={connMode === 'local' ? 'on' : ''}
                    onClick={() => setConnMode('local')}
                  >
                    📱 手机独立运行（推荐）
                  </button>
                  <button
                    type="button"
                    className={connMode === 'remote' ? 'on' : ''}
                    onClick={() => setConnMode('remote')}
                  >
                    💻 连接电脑服务端
                  </button>
                </div>
                <p className="las-desc">
                  {connMode === 'local'
                    ? '所有模型、记忆、人设、语音与 AI 对话都在手机端独立运行，随时随地打开即用。'
                    : '将对话、语音与模型请求代理到局域网内的电脑端 Layered Avatar Studio，可在手机上调用电脑端的 CLI Agent 与本地模型。'}
                </p>
              </div>

              {connMode === 'remote' && (
                <div className="las-field">
                  <label>电脑服务端地址（同一 Wi-Fi 局域网）</label>
                  <input
                    type="url"
                    value={remoteUrl}
                    onChange={e => setRemoteUrl(e.target.value)}
                    placeholder="http://192.168.1.100:5183"
                  />
                  <p className="las-desc">
                    提示：电脑端需使用 <code>--host 0.0.0.0</code> 启动（或允许局域网访问），并确保系统防火墙放行对应端口。
                  </p>
                </div>
              )}

              <div className="las-action-row">
                {connMode === 'remote' && (
                  <button type="button" className="las-btn-secondary" disabled={busy} onClick={() => void testRemoteConnection()}>
                    🧪 测试连接
                  </button>
                )}
                <button type="button" className="las-btn-primary" disabled={busy} onClick={() => void saveAll(true)}>
                  💾 保存并应用模式
                </button>
              </div>
            </div>
          )}

          {status && <div className="las-banner-ok">{status}</div>}
          {error && <div className="las-banner-err">{error}</div>}
        </div>
      </div>
    </div>
  );
}
