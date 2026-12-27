// Installs the global window.fetch interceptor when running in Capacitor Android
// or explicit mobile-standalone mode (?mobile-local=1).
// Desktop Vite / Electron runs completely untouched!
import { handleMobileBackendFetch } from './local-backend';
import { isMobileStandaloneMode } from './native-plugin';

let installed = false;

export function installMobileFetchInterceptor(): void {
  if (installed || typeof window === 'undefined') return;
  if (!isMobileStandaloneMode()) return;
  installed = true;

  const rawFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;

    let urlObj: URL;
    try {
      urlObj = new URL(rawUrl, window.location.origin);
    } catch {
      return rawFetch(input, init);
    }

    // Only intercept same-origin studio routes
    if (urlObj.origin !== window.location.origin) {
      return rawFetch(input, init);
    }

    const p = urlObj.pathname;
    if (
      p.startsWith('/__chat/') ||
      p.startsWith('/__talk/') ||
      p.startsWith('/__persona') ||
      p === '/__settings' ||
      p.startsWith('/__models/') ||
      p.startsWith('/__mobile/') ||
      p === '/models/index.json' ||
      p.startsWith('/models/')
    ) {
      const handled = await handleMobileBackendFetch(rawFetch, urlObj, init);
      if (handled) return handled;
    }

    return rawFetch(input, init);
  };
}
