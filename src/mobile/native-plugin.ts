// Capacitor native bridge for Layered Avatar Studio Android APK.
// Provides CORS-free HTTP, native Edge-TTS WebSocket, offline Android TTS fallback,
// native speech recognition, and the Android SYSTEM_ALERT_WINDOW floating pet overlay.
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeHttpRequestOptions {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD';
  headers?: Record<string, string>;
  body?: string;
  /** If true, response `body` is returned as base64 (for binary audio/zip/images). */
  responseType?: 'text' | 'base64';
  /** If true, request `body` is base64-encoded binary data. */
  bodyIsBase64?: boolean;
  timeoutMs?: number;
  /** Optional identifier allowing cancellation via cancelHttpRequest(). */
  requestId?: string;
}

export interface SaveFileOptions {
  filename: string;
  content: string;
  mimeType?: string;
  isBase64?: boolean;
}

export interface SaveFileResponse {
  ok: boolean;
  path: string;
}

export interface NativeHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  isBase64: boolean;
}

export interface EdgeTtsOptions {
  text: string;
  voice?: string;
  rate?: string;
  pitch?: string;
}

export interface EdgeTtsResponse {
  audioBase64: string;
  contentType: string;
}

export interface SystemTtsOptions {
  text: string;
  lang?: string;
  rate?: number;
  pitch?: number;
}

export interface FloatingAvatarOptions {
  model?: string;
  /** Width in dp (height scales proportionally). Default 150. */
  widthDp?: number;
  /** 0.35..1.0 */
  opacity?: number;
}

export interface LasNativePlugin {
  httpRequest(options: NativeHttpRequestOptions): Promise<NativeHttpResponse>;
  cancelHttpRequest(options: { requestId: string }): Promise<{ ok: boolean; canceled: boolean }>;
  edgeTtsSynthesize(options: EdgeTtsOptions): Promise<EdgeTtsResponse>;
  systemTtsSpeak(options: SystemTtsOptions): Promise<{ ok: boolean }>;
  systemTtsStop(): Promise<{ ok: boolean }>;
  startSpeechRecognition(options: { lang?: string }): Promise<{ text: string }>;
  checkOverlayPermission(): Promise<{ granted: boolean }>;
  requestOverlayPermission(): Promise<{ ok: boolean }>;
  startFloatingAvatar(options?: FloatingAvatarOptions): Promise<{ ok: boolean }>;
  stopFloatingAvatar(): Promise<{ ok: boolean }>;
  isFloatingAvatarRunning(): Promise<{ running: boolean }>;
  saveFile(options: SaveFileOptions): Promise<SaveFileResponse>;
  getAppInfo(): Promise<{ versionName: string; versionCode: number; platform: string }>;
}

export const LasNative = registerPlugin<LasNativePlugin>('LasNative');

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function isNativeCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isOverlayMode(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('overlay') === '1';
  } catch {
    return false;
  }
}

export function isMobileStandaloneMode(): boolean {
  if (isNativeCapacitor()) return true;
  try {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('mobile-local') === '1') return true;
  } catch {
    // ignore
  }
  return false;
}

/**
 * Exports a Blob either via Android native MediaStore/Downloads (`saveFile`)
 * or standard `<a download>` on Web/Electron.
 * Returns the saved path on Android native, or `null` on Web/Electron.
 */
export async function saveBlobAsFile(
  blob: Blob,
  filename: string,
  mimeType = blob.type || 'application/octet-stream',
): Promise<string | null> {
  if (isNativeAndroid()) {
    const isText = /^text\/|json|markdown/i.test(mimeType);
    let content: string;
    let isBase64 = false;
    if (isText) {
      content = await blob.text();
    } else {
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < buf.length; i += chunk) {
        bin += String.fromCharCode(...buf.subarray(i, i + chunk));
      }
      content = btoa(bin);
      isBase64 = true;
    }
    const res = await LasNative.saveFile({ filename, content, mimeType, isBase64 });
    return res.path;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return null;
}
