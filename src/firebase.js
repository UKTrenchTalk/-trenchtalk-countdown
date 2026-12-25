import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyBcTdz7PUBuVrb4t0CZixpokonov9bgemY",
  authDomain: "trenchtalk-fcd4f.firebaseapp.com",
  projectId: "trenchtalk-fcd4f",
  storageBucket: "trenchtalk-fcd4f.firebasestorage.app",
  messagingSenderId: "979427895601",
  appId: "1:979427895601:web:fc307c281e2bbc60d12810",
  measurementId: "G-KF1PN3X0RS"
};

const app = initializeApp(firebaseConfig);

export { app };
export const auth = getAuth(app);
// TC-105: let the SDK fall back to long-polling when the streaming WebChannel connection is blocked or wedged
// (mobile networks, proxies, phones waking from sleep). Without this, reads/listeners could hang until a restart.
// TC-113: persistent IndexedDB cache so warm opens & tab switches render cached docs instantly across reloads/tabs.
// Falls back cleanly to in-memory cache if IndexedDB is unavailable (private browsing / restricted WebView).
function createDb() {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      experimentalAutoDetectLongPolling: true,
    });
  } catch {
    return initializeFirestore(app, {
      localCache: memoryLocalCache(),
      experimentalAutoDetectLongPolling: true,
    });
  }
}
export const db = createDb();
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();