import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import SplashHost from './components/Splash.jsx'
import HumanCheckHost from "./components/HumanCheck.jsx";
import DownloadPage from "./pages/DownloadPage.jsx";
import { initNativeBridge } from "./native/nativeBridge.js";

// out14: native-app polish (Android/Windows shells) and the stand-alone /download page.
initNativeBridge();
const isDownloadPage = /^\/download\/?$/i.test(window.location.pathname);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isDownloadPage ? <DownloadPage /> : (
      <>
        <App />
        <SplashHost />
        <HumanCheckHost />
      </>
    )}
  </StrictMode>,
)
