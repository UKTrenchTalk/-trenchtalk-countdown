import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import SplashHost from './components/Splash.jsx'
import HumanCheckHost from "./components/HumanCheck.jsx";

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    <SplashHost />
    <HumanCheckHost />
  </StrictMode>,
)
