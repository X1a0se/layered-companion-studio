// Desktop default stub for @platform-mobile.
// Decouples legacy Capacitor mobile code (src/mobile/**) from the desktop TypeScript & Vite build chain.
// Mobile builds (--mode mobile-legacy) alias @platform-mobile to src/mobile/mobile-entry.ts instead.
import type { FC } from 'react';

export interface MobileSettingsModalProps {
  open: boolean;
  model: string;
  onClose: () => void;
  onConnectionChanged?: () => void;
}

export interface DesktopConnectionConfigStub {
  mode: 'local' | 'remote';
  remoteUrl?: string;
}

export function installMobileFetchInterceptor(): void {
  // no-op on desktop
}

export function initMobileViewportIfNeeded(): void {
  // no-op on desktop
}

export function isNativeAndroid(): boolean {
  return false;
}

export function isMobileStandaloneMode(): boolean {
  return false;
}

export function isOverlayMode(): boolean {
  return false;
}

export function setMobileMuted(_muted: boolean): void {
  // no-op on desktop
}

export function getConnectionConfigSync(): DesktopConnectionConfigStub {
  return { mode: 'local' };
}

export const LasNative = {
  async systemTtsStop(): Promise<{ ok: boolean }> {
    return { ok: false };
  },
  async startSpeechRecognition(_options: { lang?: string }): Promise<{ text: string }> {
    return { text: '' };
  },
};

export async function saveBlobAsFile(
  blob: Blob,
  filename: string,
  _mimeType = blob.type || 'application/octet-stream',
): Promise<string | null> {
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

export const MobileSettingsModal: FC<MobileSettingsModalProps> = () => null;
