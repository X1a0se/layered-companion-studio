// Legacy Capacitor Android entry for @platform-mobile (used only in `vite build --mode mobile-legacy`).
import './mobile.css';
import { isNativeAndroid } from './native-plugin';

export { installMobileFetchInterceptor } from './fetch-interceptor';
export {
  isMobileStandaloneMode,
  isNativeAndroid,
  isOverlayMode,
  LasNative,
  saveBlobAsFile,
} from './native-plugin';
export { setMobileMuted } from './edge-tts-client';
export { getConnectionConfigSync } from './storage';
export { MobileSettingsModal } from './MobileSettingsModal';

export function initMobileViewportIfNeeded(): void {
  if (!isNativeAndroid()) return;
  document.documentElement.classList.add('is-mobile-apk');
  void import('@capacitor/status-bar')
    .then(({ StatusBar, Style }) => {
      void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
    })
    .catch(() => {});

  const vv = window.visualViewport;
  if (vv) {
    const syncViewport = () => {
      const root = document.documentElement;
      const kbOffset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      root.style.setProperty('--las-vv-height', `${Math.round(vv.height)}px`);
      root.style.setProperty('--las-kb-offset', `${kbOffset}px`);
      root.classList.toggle('is-keyboard-open', kbOffset > 120);
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    window.addEventListener('orientationchange', () => setTimeout(syncViewport, 120));
  }
}
