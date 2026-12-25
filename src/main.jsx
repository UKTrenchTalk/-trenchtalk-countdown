import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import SplashHost, { dismissBootSplash } from './components/Splash.jsx'
import HumanCheckHost from "./components/HumanCheck.jsx";
import { initNativeBridge } from "./native/nativeBridge.js";
import NativeTitleBar from "./native/TitleBar.jsx";
import AppUpdateBanner from "./appUpdate/AppUpdateBanner.jsx"; // out16
import "./mobile/mobile20.css"; // out20: phone glow-up, loaded after the app styles
import "./desktop27.css"; // out27: full PC redesign (>=751px), loaded last
import { initMobileChrome } from "./mobile/mobileChrome.js";
import { installLoadRecovery } from "./loadRecovery.js"; // TC-105

const DownloadPage = lazy(() => import("./pages/DownloadPage.jsx"));
const WalletBridgePage = lazy(() => import("./wallet/WalletBridgePage.jsx"));

// out14: native-app polish (Android/Windows shells) and the stand-alone /download page.
// out15: custom Tauri title bar is mounted here so login, the app and /download all get it,
// without touching App.jsx (another worker may be adding notifications there).
initNativeBridge();
initMobileChrome();
installLoadRecovery();
const isDownloadPage = /^\/download\/?$/i.test(window.location.pathname);
const isWalletBridge = /^\/wallet-bridge\/?$/i.test(window.location.pathname);
if (isDownloadPage || isWalletBridge) dismissBootSplash(); // TC-44: the HTML boot splash is only for the app itself

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <NativeTitleBar />
    <div className="tt-app-shell">
      {isDownloadPage ? (
        <Suspense fallback={<div className="tt-loading" aria-hidden="true" />}><DownloadPage /></Suspense>
      ) : isWalletBridge ? (
        <Suspense fallback={<div className="tt-loading" aria-hidden="true" />}><WalletBridgePage /></Suspense>
      ) : (
        <>
          <App />
          <SplashHost />
          <HumanCheckHost />
        <AppUpdateBanner />
        </>
      )}
    </div>
  </StrictMode>,
)
