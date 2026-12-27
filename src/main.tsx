import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { installMobileFetchInterceptor } from './mobile/fetch-interceptor';
import { isNativeAndroid } from './mobile/native-plugin';
import { PreviewApp } from './editor/PreviewApp';
import { ModelImportModal } from './editor/ModelImportModal';
import { HTML_LANG, I18N, loadInitialLanguage, type UiLanguage } from './editor/i18n';
import './editor/preview.css';
import './mobile/mobile.css';

// Activate in-process standalone mobile backend before any React effect calls fetch()
installMobileFetchInterceptor();

if (isNativeAndroid()) {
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

function RootApp() {
  const urlModel = new URLSearchParams(location.search).get('model');
  const [resolvedModel, setResolvedModel] = useState<string | null>(urlModel);
  const [checking, setChecking] = useState(!urlModel);
  const [lang, setLang] = useState<UiLanguage>(loadInitialLanguage);
  const t = I18N[lang];

  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang];
    document.title = t.appTitle;
  }, [lang, t.appTitle]);

  useEffect(() => {
    if (urlModel) return;
    fetch('/models/index.json')
      .then(r => (r.ok ? r.json() : []))
      .then((list: string[]) => {
        if (Array.isArray(list) && list.length > 0) {
          setResolvedModel(list[0]);
        } else {
          setResolvedModel('');
        }
      })
      .catch(() => setResolvedModel(''))
      .finally(() => setChecking(false));
  }, [urlModel]);

  const handleChangeLang = (nextLang: UiLanguage) => {
    setLang(nextLang);
    try { localStorage.setItem('las.lang', nextLang); } catch { /* ignore */ }
    void fetch('/__settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
      body: JSON.stringify({ language: nextLang }),
    }).catch(() => {});
  };

  if (checking) {
    return <div className="las-onboarding-shell"><div className="status">{t.checkingModels}</div></div>;
  }

  if (!resolvedModel) {
    return (
      <ModelImportModal
        open
        inline
        lang={lang}
        onChangeLang={handleChangeLang}
        currentModel=""
        installedModels={[]}
        onModelImported={modelId => {
          const url = new URL(location.href);
          url.searchParams.set('model', modelId);
          location.assign(url);
        }}
      />
    );
  }

  return <PreviewApp model={resolvedModel} />;
}

createRoot(document.getElementById('root')!).render(<RootApp />);
