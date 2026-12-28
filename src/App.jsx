import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { onAuthStateChanged, signOut } from "firebase/auth";

import { collection, doc, getDoc, getDocFromCache, getDocs, limit, query, setDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch, onSnapshot } from "firebase/firestore";
import { withTimeout } from "./loadRecovery.js"; // TC-105
const loadMessages = () => import("./components/Messages.jsx");
const loadProfileEditor = () => import("./components/ProfileEditor.jsx");
const loadProfilePage = () => import("./components/ProfilePage.jsx");
const loadProfileSettings = () => import("./components/ProfileSettings.jsx");
const loadLegalPage = () => import("./legal/LegalPage.jsx");
const loadWalletPage = () => import("./wallet/WalletPage.jsx");
const loadAdminPage = () => import("./admin/AdminPage.jsx");
const loadPremiumPage = () => import("./premium/PremiumPage.jsx");
const loadCommunitiesPage = () => import("./communities/CommunitiesPage.jsx");
const loadLiveStreamsPage = () => import("./social/LiveStreamsPage.jsx");
const loadVoiceRoomsPage = () => import("./social/VoiceRoomsPage.jsx");
const loadCallOverlay = () => import("./social/CallOverlay.jsx");
const loadToolsPage = () => import("./tools/ToolsPage.jsx"); // Tools Hub
const ToolsPage = lazy(loadToolsPage);
const TOOLS_PAGES = ["tools-search", "tools-scan", "tools-track", "tools-calc"];

const PAGE_LOADERS = {
  messages: loadMessages,
  communities: loadCommunitiesPage,
  live: loadLiveStreamsPage,
  rooms: loadVoiceRoomsPage,
  wallet: loadWalletPage,
  profile: loadProfilePage,
  "public-profile": loadProfilePage,
  "profile-settings": loadProfileSettings,
  "profile-customisation": loadProfileEditor,
  admin: loadAdminPage,
  premium: loadPremiumPage,
  legal: loadLegalPage,
  "tools-search": loadToolsPage,
  "tools-scan": loadToolsPage,
  "tools-track": loadToolsPage,
  "tools-calc": loadToolsPage,
};
const _prefetched = new Set();
function prefetchPage(page) {
  const loader = PAGE_LOADERS[page];
  if (!loader || _prefetched.has(loader)) return;
  _prefetched.add(loader);
  loader().catch(() => { _prefetched.delete(loader); });
}

const Messages = lazy(loadMessages);
import EmailVerifyGate, { needsEmailVerification } from "./components/EmailVerifyGate.jsx";

import { auth, db } from "./firebase.js";
import { pushFor } from "./notifications/notifyServer.js"; // out16
import { registerNativeBack } from "./native/nativeBridge.js"; // out20: Android back button
import NotificationCenter from "./notifications/NotificationCenter.jsx"; // out16

const Login = lazy(() => import("./pages/login.jsx"));

import trendingService from "./Services/trendingservice.js";

import tokenService from "./Services/tokenservice.js";

import { enrichTokens } from "./Services/marketDataService.js";
import { searchCoins, coinKey, lookupTokens } from "./coins/coinData.js"; // out32
import { startMentionFeed, getUnreadMentions, markMentionRead } from "./mentions/mentionService.js"; // TC-54 @mentions
import { MentionDot } from "./mentions/MentionPicker.jsx";
import { AlertWatcher, WatchStar, WatchlistStrip, useWatchlist } from "./premium/CoinTools.jsx"; // TC-46
import { PREMIUM_ENABLED } from "./premium/premium.js"; // TC-100: Premium master switch
import { fmtMoney, fmtPrice, fmtChange, fmtAge } from "./coins/format.js"; // out32
import "./coins/coins.css"; // out32

import "./App.css";
import "./messages25.css";
import "./desktop25.css";
import "./social/socialHub.css";
import { SOCIAL_HUB_ITEMS, SOCIAL_HUB_PAGES, watchIncomingCalls, watchLiveCounts } from "./social/socialCounts.js";
import { usePresenceHeartbeat } from "./presence25.js";
import { isIncognito } from "./privacy/incognito.js"; // TC-102
import IncognitoPill from "./privacy/IncognitoPill.jsx"; // TC-102

const ProfileEditor = lazy(loadProfileEditor);
const ProfilePage = lazy(loadProfilePage);
const ProfileSettings = lazy(loadProfileSettings);
import { applyAppearance, resolvePreferences, APPEARANCE_EVENT } from "./theme.js";
import Icon from "./components/Icon.jsx";
const Onboarding = lazy(() => import("./components/Onboarding.jsx"));
const onboardingStorageKey = (uid) => `tt-onboarding-done-${uid}`;
import { holdSplash, releaseSplash } from "./components/Splash.jsx";
import AccountSwitcher from "./accounts/AccountSwitcher.jsx";
import { CryptoFeedsButton } from "./feeds/CryptoFeeds.jsx"; // TC-50: ••• crypto feeds picker
import { forgetCredential } from "./accounts/accountVault.js";
const LegalPage = lazy(loadLegalPage);
const TermsGate = lazy(() => import("./legal/TermsGate.jsx"));
import NotAdvice from "./legal/NotAdvice.jsx";
import { LEGAL_NAV_LINKS, LEGAL_VERSION } from "./legal/legalMeta.js";
import { limits, retryMessage } from "./security/guard.js";
import { addRateStamp, cooldownMessage } from "./security/rateStamp.js";
import { guardHuman } from "./security/suspicion.js";

// TC-113: persistent SWR cache for Explore People/Communities + TrenchTalk coin live prices.
const EXPLORE_LS_PREFIX = "tt-explore-v1:";
const EXPLORE_FRESH_MS = 5 * 60 * 1000;
const EXPLORE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const TT_LIVE_LS_KEY = "tt-launch-live-v1";

function serializeExploreRows(collectionName, rows) {
  if (collectionName === "publicProfiles") {
    return rows.slice(0, 200).map((r) => ({
      id: r.id, uid: r.uid || r.id, username: r.username, displayName: r.displayName, name: r.name,
      bio: r.bio, avatarUrl: r.avatarUrl, bannerUrl: r.bannerUrl, bannerPosition: r.bannerPosition,
      avatarShape: r.avatarShape, decoration: r.decoration, nameStyle: r.nameStyle, badgeText: r.badgeText,
      accentColor: r.accentColor, cardColor: r.cardColor, borderColor: r.borderColor, nameColor: r.nameColor,
      avatarBorderColor: r.avatarBorderColor, profileTheme: r.profileTheme, verified: r.verified,
      isBot: r.isBot, bot: r.bot, mirrorAccount: r.mirrorAccount, role: r.role, accountType: r.accountType,
      mirrorSource: r.mirrorSource, incognito: r.incognito, hideFromPeople: r.hideFromPeople,
    }));
  }
  if (collectionName === "communities") {
    return rows.slice(0, 200).map((r) => ({
      id: r.id, name: r.name, title: r.title, slug: r.slug, handle: r.handle,
      description: r.description, bio: r.bio, iconUrl: r.iconUrl, bannerUrl: r.bannerUrl,
      memberCount: r.memberCount, membersCount: r.membersCount,
    }));
  }
  return null;
}

function readExploreLs(collectionName) {
  try {
    const raw = localStorage.getItem(EXPLORE_LS_PREFIX + collectionName);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.rows) || Date.now() - (parsed.at || 0) > EXPLORE_MAX_AGE_MS) return null;
    return { rows: parsed.rows, loadedAt: parsed.at };
  } catch { return null; }
}

function writeExploreLs(collectionName, rows) {
  const lean = serializeExploreRows(collectionName, rows);
  if (!lean) return;
  try {
    localStorage.setItem(EXPLORE_LS_PREFIX + collectionName, JSON.stringify({ at: Date.now(), rows: lean }));
  } catch { /* storage full or blocked */ }
}

function readTtLiveLs() {
  try {
    const raw = localStorage.getItem(TT_LIVE_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.data !== "object" || Date.now() - (parsed.at || 0) > EXPLORE_MAX_AGE_MS) return {};
    return parsed.data || {};
  } catch { return {}; }
}

function writeTtLiveLs(map) {
  try {
    localStorage.setItem(TT_LIVE_LS_KEY, JSON.stringify({ at: Date.now(), data: map }));
  } catch { /* ignore */ }
}

const termsStorageKey = (uid) => `tt-terms-accepted-${uid}`;
const readLocal = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const writeLocal = (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } };

function LegalLinks({ onOpen }) {
  return (
    <nav className="tt-legal-links" aria-label="Legal">
      <a href="/about/" className="tt-legal-about">About</a>
      {LEGAL_NAV_LINKS.map(item => <button key={item.id} type="button" onClick={() => onOpen(item.id)}>{item.short}</button>)}
    </nav>
  );
}
import { PersonCard, RailProfile, DrawerProfile } from "./components/ProfileMini.jsx";
import { getCachedProfile, primeProfile, useLiveProfile } from "./profiles/liveProfiles.jsx";
import { ReportHost, openReport } from "./admin/ReportDialog.jsx"; // out29
import LockScreen from "./admin/LockScreen.jsx"; // out29
import { isStaffProfile, restrictionOf, watchModeration } from "./admin/adminService.js"; // out29
// Wallet (Solana libraries) loads only when the Wallet page is opened.
// TC-84: hide bot accounts (crypto X mirror bots and anything flagged as a bot) from the People tab.
const CRYPTO_MIRROR_HANDLES = new Set([
  "solana", "ethereum", "binance", "bitcoin", "coinbase", "base",
  "phantom", "jupiterexchange", "pumpfun", "chainlink", "avax",
  "arbitrum", "hyperliquidx", "metamask"
]);
function isBotProfile(item) {
  if (!item) return false;
  const ids = [item.id, item.uid].map((v) => String(v || "").toLowerCase());
  if (ids.some((v) => v.startsWith("xmirror_"))) return true;
  if (item.mirrorAccount === true || item.isBot === true || item.bot === true) return true;
  if (String(item.role || "").toLowerCase() === "bot" || String(item.accountType || "").toLowerCase() === "bot") return true;
  if (item.mirrorSource) return true;
  // Mirror bot whose doc id lost the prefix: match a mirrored handle only if the id looks bot-like,
  // so real members named e.g. "solana" stay visible.
  const handle = String(item.username || item.handle || "").replace(/^@/, "").toLowerCase();
  if (CRYPTO_MIRROR_HANDLES.has(handle) && ids.some((v) => v.includes("mirror") || v.includes("bot"))) return true;
  return false;
}

const WalletPage = lazy(loadWalletPage);
const CoinDetail = lazy(() => import("./coins/CoinDetail.jsx")); // out32: chart + stats sheet
const AdminPage = lazy(loadAdminPage); // out29
const PremiumPage = lazy(loadPremiumPage); // TC-46
const SplitView = lazy(() => import("./premium/SplitView.jsx")); // TC-47
import { setFocusPost } from "./communities/focusPost.js";
const CommunitiesPage = lazy(loadCommunitiesPage);
const LiveStreamsPage = lazy(loadLiveStreamsPage);
const VoiceRoomsPage = lazy(loadVoiceRoomsPage);
const CallOverlay = lazy(loadCallOverlay);
import SocialErrorBoundary, { SocialOfflineBar } from "./social/SocialErrorBoundary.jsx";
import JoinedCommunities from "./communities/JoinedCommunities.jsx";
import CommunityNotifications from "./communities/CommunityNotifications.jsx";
import { PostsProvider, PostComposer, HomeFeed, PostDetail, SavedPosts, ProfilePosts, ProfileReposts, PostCard, useAuthorPostCount } from "./posts/Posts.jsx"; // out20
import { CommunityIcon } from "./communities/CommunityIcon.jsx";
import { watchNotifications, markNotificationsRead, deleteNotification } from "./communities/communityService.js";
import { UserAvatar, UserName } from "./profiles/liveProfiles.jsx";
import { DecoratedAvatar, decorationId } from "./components/profileCosmetics.jsx";
import { isNativeApp } from "./native/nativeBridge.js"; // out14
import GetAppCard from "./native/GetAppCard.jsx"; // out14
import CreateMenu from "./create/CreateMenu.jsx";
import CoinLogo from "./coins/CoinLogo.jsx"; // TC-108
import YapChat, { YapLauncher, YapModNotice } from "./yap/YapChat.jsx"; // TC-121
import { useTrenchTalkLaunches, findLaunch, launchToCoin } from "./create/trenchtalkLaunches.js"; // TC-59
const CreateMemecoinModal = lazy(() => import("./create/CreateMemecoinModal.jsx"));



const NEW_TOKEN_DELAY = 10 * 60 * 1000;

const TOKEN_REFRESH_INTERVAL = 15000;

const IMAGE_REFRESH_INTERVAL = 30 * 1000;



const navigation = [
  { id: "home", icon: "home", label: "Home" },
  { id: "explore", icon: "search", label: "Explore" },
  { id: "notifications", icon: "bell", label: "Notifications" },
  { id: "social", icon: "social", label: "Social" },
  { id: "tools", icon: "tools", label: "Tools" }, // Tools Hub replaces Saved (Saved now lives on your Profile)
  { id: "wallet", icon: "wallet", label: "Wallet" }, // out28: Wallet moved here from the profile menus
  { id: "premium", icon: "spark", label: "Premium" }, // TC-46
].filter((item) => PREMIUM_ENABLED || item.id !== "premium"); // TC-100

// Phone bottom tab bar (X / Discord style). Create sits in the middle.
const mobileTabs = [
  { id: "home", icon: "home", label: "Home" },
  { id: "explore", icon: "search", label: "Explore" },
  { id: "social", icon: "social", label: "Social" },
  { id: "tools", icon: "tools", label: "Tools" }, // TC-126: Tools on the phone bottom bar
  { id: "notifications", icon: "bell", label: "Alerts" },
];

function timeAgo(value) {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  const seconds = Math.max(0, (Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}



function Avatar({ letter, large = false, imageUrl, decoration }) {

  if (decorationId(decoration) !== "none") {
    return (
      <DecoratedAvatar decoration={decoration} className="is-small">
        <Avatar letter={letter} large={large} imageUrl={imageUrl} />
      </DecoratedAvatar>
    );
  }

  return (

    <div className={`tt-avatar ${large ? "large" : ""}`}>

      {imageUrl ? (

        <img src={imageUrl} alt="Profile" loading="lazy" decoding="async" />

      ) : (

        letter || "T"

      )}

    </div>

  );

}



// out32: shared coin formatters (missing data shows "—", tiny prices use 0.0₅1874 notation).
const formatMoney = fmtMoney;
const formatPrice = fmtPrice;
const formatChange = fmtChange;
function toBrowserImageUri(uri) {

  if (!uri || typeof uri !== "string") return null;



  const value = uri.trim();



  if (value.startsWith("ipfs://")) {

    return `https://ipfs.io/ipfs/${value.slice(7)}`;

  }



  if (value.startsWith("ar://")) {

    return `https://arweave.net/${value.slice(5)}`;

  }



  if (value.startsWith("https://") || value.startsWith("http://")) {

    return value;

  }



  return null;

}



async function fetchTokenImage(token) {

  if (token.uri) {

    const metadataUrl = toBrowserImageUri(token.uri);



    if (metadataUrl) {

      try {

        const controller = new AbortController();

        const timeout = setTimeout(() => controller.abort(), 5000);



        try {

          const response = await fetch(metadataUrl, {

            signal: controller.signal

          });



          if (response.ok) {

            const metadata = await response.json();

            const image = toBrowserImageUri(

              metadata.image ||

              metadata.image_url ||

              metadata.logoURI ||

              metadata.logo ||

              metadata.properties?.files?.[0]?.uri

            );



            if (image) return image;

          }

        } finally {

          clearTimeout(timeout);

        }

      } catch (error) {

        console.warn("[Token images] Metadata lookup failed:", error.message);

      }

    }

  }



  if (token.mint) {

    try {

      const controller = new AbortController();

      const timeout = setTimeout(() => controller.abort(), 5000);



      try {

        const response = await fetch(

          `https://api.jup.ag/tokens/v2/search?query=${encodeURIComponent(token.mint)}`,

          { signal: controller.signal }

        );



        if (response.ok) {

          const results = await response.json();

          const match = Array.isArray(results)

            ? results.find((item) => item.id === token.mint)

            : null;



          const image = toBrowserImageUri(match?.icon);

          if (image) return image;

        }

      } finally {

        clearTimeout(timeout);

      }

    } catch (error) {

      console.warn("[Token images] Jupiter lookup failed:", error.message);

    }

  }



  return null;

}



function TokenCard({ token, index, onImageError, onOpen, wl }) {
  const market = token.market || {};
  const image = token.imageUrl || market.imageUrl;
  const priceChange = formatChange(market.priceChange24h);
  const age = fmtAge(market.pairCreatedAt);
  const open = () => onOpen?.(token);
  // out32: the whole card opens the coin's chart + stats. Market cap falls back to FDV, clearly labelled.
  return (
    <article className={`tt-token-card is-mention-host ${onOpen ? "is-clickable" : ""}`} role={onOpen ? "button" : undefined} tabIndex={onOpen ? 0 : undefined}
      aria-label={onOpen ? `${token.name || token.symbol}: open chart` : undefined}
      onClick={open} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } }}>
      <MentionDot match={n => n.surface === "coin" && n.coinKey === coinKey(token)} className="is-corner" label="You were mentioned in this coin's chat" />
      <div className="tt-token-card-top">
        <div className="tt-token-identity">

          {image ? (

            <CoinLogo

              className="tt-token-image"

              src={image}

              alt={token.name || token.symbol || "Token"}

              loading="lazy"

              onError={(event) => {

                event.currentTarget.style.display = "none";

                onImageError?.(token.mint);



                const placeholder =

                  event.currentTarget.parentElement.querySelector(

                    ".tt-token-placeholder"

                  );



                if (placeholder) {

                  placeholder.style.display = "flex";

                }

              }}

            />

          ) : null}



          <div

            className="tt-token-placeholder"

            style={{ display: image ? "none" : "flex" }}

          >

            <svg

              className="tt-token-placeholder-icon"

              viewBox="0 0 40 40"

              role="img"

              aria-label="Token image unavailable"

            >

              <path

                d="M20 3.5 35 12v16L20 36.5 5 28V12L20 3.5Z"

                fill="none"

                stroke="currentColor"

                strokeWidth="2.2"

                strokeLinejoin="round"

              />

              <path

                d="m13 15 7-4 7 4v10l-7 4-7-4V15Z"

                fill="currentColor"

                opacity=".18"

              />

              <path

                d="m13 15 7 4 7-4M20 19v10"

                fill="none"

                stroke="currentColor"

                strokeWidth="2"

                strokeLinejoin="round"

              />

            </svg>

          </div>



          <div className="tt-token-name">

            <strong>{token.name || "Unknown Token"}</strong>

            <span>${token.symbol || "UNKNOWN"}</span>

          </div>

        </div>



        <span className="tt-token-rank-wrap">{token.ttLaunch && <span className="tt-tt-launch-badge" title="Launched on TrenchTalk">TrenchTalk</span>}{wl && <WatchStar coin={token} wl={wl} />}<span className="tt-token-rank">#{index + 1}</span></span>
      </div>
      <div className="tt-token-price tt-token-valuation">
        {market.marketCapOrFdv ? <>{formatMoney(market.marketCapOrFdv)}<small>{market.valuationType === "FDV" ? "FDV" : "MC"}</small></> : <span className="tt-token-na">MC unavailable</span>}
      </div>
      <div className="tt-token-stats">
        <div><span>Price</span><strong>{formatPrice(market.priceUsd)}</strong></div>
        <div><span>24h volume</span><strong>{formatMoney(market.volume24h)}</strong></div>
        <div><span>{token.source === "coingecko" ? "Rank" : "Liquidity"}</span><strong>{token.source === "coingecko" ? (token.marketCapRank ? `#${token.marketCapRank}` : "—") : formatMoney(market.liquidity)}</strong></div>
        <div><span>24h change</span><strong className={priceChange === null ? "" : Number(market.priceChange24h) >= 0 ? "positive" : "negative"}>{priceChange || "—"}</strong></div>
      </div>
      <div className="tt-token-card-footer">
        <span className="tt-token-protocol">{token.protocol || "Solana"}{age ? ` · ${age} old` : ""}</span>
        <span className="tt-token-open" aria-hidden="true">Open ›</span>
      </div>
    </article>
  );
}
function TokenSkeleton() {
  return <article className="tt-token-card tt-token-skeleton" aria-hidden="true"><span /><span /><span /></article>;
}
function isMissingCollectionError(error) {
  const code = String(error?.code || error?.message || "").toLowerCase();
  return code.includes("permission-denied") || code.includes("not-found");
}

function EmptyState({ icon, title, description, children }) {
  return (
    <div className="tt-empty-feed">
      <div className="tt-empty-symbol" aria-hidden="true">{icon}</div>
      <h2>{title}</h2>
      <p>{description}</p>
      {children && <div className="tt-empty-actions">{children}</div>}
    </div>
  );
}



function App() {

  const [user, setUser] = useState(null);
  // TC-102: Incognito Mode stops the presence heartbeat, so nobody sees you online / last online.
  const ownLiveProfile = useLiveProfile(user?.uid);
  const ownIncognito = isIncognito(ownLiveProfile);
  usePresenceHeartbeat(ownIncognito ? null : user?.uid);
  // TC-102: the "Incognito" pill (sidebar / drawer / own profile) jumps to Settings → Data & Privacy.
  useEffect(() => {
    const open = () => navigate("profile-settings");
    window.addEventListener("tt:open-privacy-settings", open);
    return () => window.removeEventListener("tt:open-privacy-settings", open);
  });

  const [profile, setProfile] = useState(null);
  const [appPreferences, setAppPreferences] = useState(null);

  const [authLoading, setAuthLoading] = useState(true);

  const [, setEmailVerifyTick] = useState(0); // TC-90: re-render once the email gets verified

const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [fabMenuOpen, setFabMenuOpen] = useState(false);
  // TC-107: ?launchCoin=1 (Phantom Mobile QR from the launch modal) opens Create a memecoin straight away.
  const [memecoinOpen, setMemecoinOpen] = useState(() => { try { const q = new URLSearchParams(window.location.search); return q.get("launchCoin") === "1" || q.get("launch") === "1"; } catch { return false; } });
  const [openCreateCommunity, setOpenCreateCommunity] = useState(false);
  const [openLiveStudio, setOpenLiveStudio] = useState(false);
  const [openCreateRoom, setOpenCreateRoom] = useState(false);
  const [livePrefill, setLivePrefill] = useState(null);
  const [roomPrefill, setRoomPrefill] = useState(null);
  const [hasActiveRoom, setHasActiveRoom] = useState(false);
  const [hasActiveStream, setHasActiveStream] = useState(false);
  const createMenuRef = useRef(null);

  const [showLogin, setShowLogin] = useState(false);

  // Deep links: /?live=<id>, /?room=<id>, /?c=<slug>, /?page=communities&c=<slug>, /?page=post&id=<id>
  const initialLink = useMemo(() => {
    if (typeof window === "undefined") return {};
    const params = new URLSearchParams(window.location.search);
    const liveParam = params.get("live") || params.get("stream") || "";
    const roomParam = params.get("room") || "";
    const communityParam = params.get("c") || "";
    const rawPage = params.get("page") || "";
    const inferredPage = liveParam ? "live" : roomParam ? "rooms" : (communityParam && !rawPage) ? "communities" : rawPage;
    const link = {
      page: inferredPage,
      community: communityParam,
      post: params.get("id") || "",
      room: roomParam,
      live: liveParam,
    };
    if (link.page === "communities" && link.community && params.get("p")) setFocusPost(link.community, params.get("p"));
    return link;
  }, []);
  const [initialRoomId, setInitialRoomId] = useState(() => initialLink.room || "");
  const [initialStreamId, setInitialStreamId] = useState(() => initialLink.live || "");

  // Strip consumed deep-link query params after initial routing so refreshing doesn't re-trigger jumps
  useEffect(() => {
    if (typeof window === "undefined" || !window.location.search) return;
    const params = new URLSearchParams(window.location.search);
    const consumed = ["live", "stream", "room", "c", "page", "id", "p"];
    let dirty = false;
    for (const key of consumed) {
      if (params.has(key)) {
        params.delete(key);
        dirty = true;
      }
    }
    if (dirty) {
      const qs = params.toString();
      const nextUrl = window.location.pathname + (qs ? "?" + qs : "") + (window.location.hash || "");
      try { window.history.replaceState(window.history.state, "", nextUrl); } catch {}
    }
  }, []);

  const [activePage, setActivePage] = useState(() => (["communities", "messages", "live", "rooms", "notifications", "wallet", "premium", ...TOOLS_PAGES].includes(initialLink.page) ? initialLink.page : initialLink.page === "post" && /^[A-Za-z0-9]{1,40}$/.test(initialLink.post) ? "post" : "home"));
  const [activePost, setActivePost] = useState(() => (initialLink.page === "post" && /^[A-Za-z0-9]{1,40}$/.test(initialLink.post) ? { id: initialLink.post, reply: false } : null));
  const postReturnRef = useRef("home");
  const [activeCommunityId, setActiveCommunityId] = useState(() => (initialLink.page === "communities" && /^[a-z0-9_-]{2,64}$/i.test(initialLink.community) ? initialLink.community : null));
  const [communityNotifications, setCommunityNotifications] = useState([]);
  const [legalDoc, setLegalDoc] = useState("terms");
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [profileRetryDone, setProfileRetryDone] = useState(false);
  // TC-106: signed in but users/{uid} confirmed missing (e.g. Google sign-up abandoned before "Choose a username").
  const [profileMissingUid, setProfileMissingUid] = useState("");
  const [profileReloadKey, setProfileReloadKey] = useState(0);
  const [termsAcceptedLocal, setTermsAcceptedLocal] = useState("");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [socialHubOpen, setSocialHubOpen] = useState(() => SOCIAL_HUB_PAGES.includes(initialLink.page));
  const [mobileSocialOpen, setMobileSocialOpen] = useState(() => SOCIAL_HUB_PAGES.includes(initialLink.page));
  const [toolsHubOpen, setToolsHubOpen] = useState(() => TOOLS_PAGES.includes(initialLink.page));
  const [mobileToolsOpen, setMobileToolsOpen] = useState(() => TOOLS_PAGES.includes(initialLink.page));
  const [socialCounts, setSocialCounts] = useState({ liveCount: 0, roomCount: 0 });
  const [incomingCall, setIncomingCall] = useState(null);
  const [outgoingCall, setOutgoingCall] = useState(null);
  const dismissedCallIdRef = useRef("");
  const drawerTouchRef = useRef(null);
  useEffect(() => {
    if (!mobileSidebarOpen) return undefined;
    const onKey = (event) => { if (event.key === "Escape") setMobileSidebarOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileSidebarOpen]);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);

  const [feedTab, setFeedTab] = useState("for-you");

  const [search, setSearch] = useState("");




  const [exploreTab, setExploreTab] = useState("trending");
  const [exploreResults, setExploreResults] = useState([]);
  const [exploreSourceRows, setExploreSourceRows] = useState([]);
  const exploreCacheRef = useRef(new Map());
  const [exploreLoading, setExploreLoading] = useState(false);
  const [exploreError, setExploreError] = useState("");
  const [exploreReload, setExploreReload] = useState(0);
  const [viewingPublicProfile, setViewingPublicProfile] = useState(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState(() => {
    try {
      const raw = JSON.parse(localStorage.getItem("tt-saved-accounts") || "[]");
      const unique = new Map();
      for (const item of (Array.isArray(raw) ? raw : [])) {
        if (item?.uid && !unique.has(item.uid)) unique.set(item.uid, item);
      }
      return [...unique.values()];
    } catch { return []; }
  });
  const [accountSheet, setAccountSheet] = useState({ view: "list", autoUid: "" }); // TC-49
  const [socialState, setSocialState] = useState({ following: false, friendStatus: "none", busy: false, error: "" });
  const [friendRequests, setFriendRequests] = useState([]);
  const [messageContacts, setMessageContacts] = useState([]);
  // Your own counts live app-wide (loaded as soon as you sign in) so the phone
  // drawer, sidebar and profile always agree. null = still loading, never 0.
  const [ownStats, setOwnStats] = useState({ followers: null, following: null, friends: null });
  const [ownFriends, setOwnFriends] = useState([]);
  // Counts for the public profile you're viewing (separate from your own).
  const [viewedStats, setViewedStats] = useState({ followers: null, following: null, friends: null });
  const [viewedFriends, setViewedFriends] = useState([]);
  const viewingOther = activePage === "public-profile";
  const relationshipStats = useMemo(() => {
    const source = viewingOther ? viewedStats : ownStats;
    return { followers: source.followers ?? 0, following: source.following ?? 0, friends: source.friends ?? 0 };
  }, [viewingOther, viewedStats, ownStats]);
  const profileFriends = viewingOther ? viewedFriends : ownFriends;


  const [trendingTokens, setTrendingTokens] = useState([]);
  // TC-59: coins launched through TrenchTalk's Create a memecoin.
  const ttLaunches = useTrenchTalkLaunches();
  const [coinsView, setCoinsView] = useState("trending"); // "trending" | "trenchtalk"
  const [ttLive, setTtLive] = useState(() => readTtLiveLs()); // mint -> live DexScreener coin

  const [newTokens, setNewTokens] = useState([]);

  const [enrichedNewTokens, setEnrichedNewTokens] = useState([]);

  const [searchResults, setSearchResults] = useState([]);

  const [searchLoading, setSearchLoading] = useState(false);
  const [openCoin, setOpenCoin] = useState(null); // out32: coin detail sheet

  const [tokenConnected, setTokenConnected] = useState(false);

  const [clock, setClock] = useState(Date.now());

  const [failedImageMints, setFailedImageMints] = useState(() => new Set());



  const imageSourcesRef = useRef({

    newTokens: [],

    trendingTokens: [],

    searchResults: []

  });



  const failedImageMintsRef = useRef(failedImageMints);



  imageSourcesRef.current = {

    newTokens,

    trendingTokens,

    searchResults

  };



  failedImageMintsRef.current = failedImageMints;



  // Close the Create menu when the user clicks elsewhere or presses Escape.
  useEffect(() => {
    if (!createMenuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (event.target.closest?.(".tt-cm-sheet-layer")) return;
      if (event.target.closest?.(".tt-create-menu")) return; // TC-108: the desktop menu is portalled to <body>
      if (createMenuRef.current && !createMenuRef.current.contains(event.target)) setCreateMenuOpen(false);
    };
    const handleKeyDown = (event) => { if (event.key === "Escape") setCreateMenuOpen(false); };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [createMenuOpen]);

  useEffect(() => {
    const open = () => openAccountManager("add");
    window.addEventListener("tt-open-add-account", open);
    return () => window.removeEventListener("tt-open-add-account", open);
  }, []);

  // TC-49: account switcher sheet. "list" = 1-click switching, "add" = sign in to another account.
  function openAccountManager(view = "list", autoUid = "") {
    setAccountSheet({ view: view === "add" ? "add" : "list", autoUid });
    setAccountModalOpen(true);
  }

  // Tapping a saved account anywhere (profile sidebars, drawer) switches straight away; the sheet shows progress
  // and only asks for a password when this device has no working saved sign-in for it.
  function selectRememberedAccount(item) {
    if (!item?.uid || item.uid === user?.uid) return;
    openAccountManager("list", item.uid);
  }

  function rememberAccount(accountUser) {
    if (!accountUser?.uid || !accountUser?.email) return;
    setSavedAccounts((previous) => {
      const current = previous.find((item) => item.uid === accountUser.uid) || {};
      const providers = (accountUser.providerData || []).map((entry) => entry?.providerId).filter(Boolean);
      const next = [{
        ...current,
        uid: accountUser.uid,
        email: accountUser.email,
        displayName: current.displayName || accountUser.displayName || accountUser.email.split("@")[0],
        avatarUrl: current.avatarUrl || accountUser.photoURL || "",
        ...(providers.length ? { providers } : {})
      }, ...previous.filter((item) => item.uid !== accountUser.uid)].slice(0, 8);
      try { localStorage.setItem("tt-saved-accounts", JSON.stringify(next)); } catch (error) { console.warn("Could not save account list:", error); }
      return next;
    });
  }

  function handleAccountSwitched() {
    setAccountModalOpen(false);
    setViewingPublicProfile(null);
    setActivePage("home");
  }

  function forgetSavedAccount(uid) {
    if (!uid || uid === user?.uid) return;
    forgetCredential(uid);
    setSavedAccounts((previous) => {
      const next = previous.filter((item) => item.uid !== uid);
      try { localStorage.setItem("tt-saved-accounts", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  useEffect(() => {
    const removeSaved = (event) => {
      const uid = event.detail;
      if (!uid || uid === user?.uid) return;
      forgetCredential(uid);
      setSavedAccounts((previous) => {
        const next = previous.filter((item) => item.uid !== uid);
        try { localStorage.setItem("tt-saved-accounts", JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
    };
    window.addEventListener("tt-remove-saved-account", removeSaved);
    return () => window.removeEventListener("tt-remove-saved-account", removeSaved);
  }, [user?.uid]);


  // Social graph: follows are immediate; friendships require recipient acceptance.
  async function refreshSocialState(target) {
    if (!user?.uid || !target?.uid || target.uid === user.uid) return;
    try {
      const [followingSnap, outgoingSnap, incomingSnap, friendsSnap] = await Promise.all([
        getDoc(doc(db, "users", user.uid, "following", target.uid)),
        getDoc(doc(db, "users", user.uid, "friendRequestsSent", target.uid)),
        getDoc(doc(db, "users", user.uid, "friendRequestsReceived", target.uid)),
        getDoc(doc(db, "users", user.uid, "friends", target.uid))
      ]);
      setSocialState({
        following: followingSnap.exists(),
        friendStatus: friendsSnap.exists() ? "friends" : outgoingSnap.exists() ? "sent" : incomingSnap.exists() ? "received" : "none",
        busy: false, error: ""
      });
    } catch (error) {
      console.error("Social state load failed:", error);
      setSocialState(current => ({ ...current, error: "Could not load relationship status." }));
    }
  }

  useEffect(() => {
    if (activePage === "public-profile" && viewingPublicProfile?.uid) refreshSocialState(viewingPublicProfile);
  }, [activePage, viewingPublicProfile?.uid, user?.uid]);

  async function handleFollow(target, shouldFollow) {
    if (!user?.uid || !target?.uid || target.uid === user.uid) return;
    const followGate = limits.follow.hit(user.uid);
    if (!followGate.ok) { setSocialState(current => ({ ...current, error: retryMessage(followGate.retryIn) })); return; }
    if (shouldFollow) {
      try { await guardHuman("follow"); }
      catch (checkError) { setSocialState(current => ({ ...current, error: checkError.message })); return; }
    }
    setSocialState(current => ({ ...current, busy: true, error: "" }));
    const me = user.uid, them = target.uid;
    const batch = writeBatch(db);
    const followingRef = doc(db, "users", me, "following", them);
    const followerRef = doc(db, "users", them, "followers", me);
    if (shouldFollow) {
      const data = { uid: them, displayName: target.displayName || target.username || "Member", username: target.username || "", avatarUrl: target.avatarUrl || "", createdAt: serverTimestamp() };
      batch.set(followingRef, data);
      batch.set(followerRef, { uid: me, displayName: profile?.displayName || user.displayName || user.email?.split("@")[0], username: profile?.username || "", avatarUrl: profile?.avatarUrl || "", createdAt: serverTimestamp() });
      addRateStamp(batch, db, me, "follow"); // server-side cooldown (firestore.rules)
    } else {
      batch.delete(followingRef); batch.delete(followerRef);
    }
    try { await batch.commit(); if (shouldFollow) pushFor("follow", them); /* out16 */ await refreshSocialState(target); }
    catch (error) { console.error("Follow update failed:", error); setSocialState(current => ({ ...current, busy: false, error: error?.code === "permission-denied" ? cooldownMessage("following") : (error.message || "Follow update failed.") })); }
  }

  async function handleFriendRequest(target) {
    if (!user?.uid || !target?.uid || target.uid === user.uid) return;
    const requestGate = limits.friendRequest.hit(user.uid);
    if (!requestGate.ok) { setSocialState(current => ({ ...current, error: retryMessage(requestGate.retryIn, "sending requests") })); return; }
    try { await guardHuman("friendRequest"); }
    catch (checkError) { setSocialState(current => ({ ...current, error: checkError.message })); return; }
    setSocialState(current => ({ ...current, busy: true, error: "" }));
    const me = user.uid, them = target.uid;
    const outgoing = doc(db, "users", me, "friendRequestsSent", them);
    const incoming = doc(db, "users", them, "friendRequestsReceived", me);
    const payload = { fromUid: me, toUid: them, fromName: profile?.displayName || user.displayName || user.email?.split("@")[0] || "Member", fromUsername: profile?.username || "", fromAvatarUrl: profile?.avatarUrl || "", toName: target.displayName || target.username || "Member", createdAt: serverTimestamp() };
    try {
      // One batch with the cooldown stamp: the rules reject requests sent faster than every 3 s.
      const requestBatch = writeBatch(db);
      requestBatch.set(outgoing, payload); requestBatch.set(incoming, payload);
      addRateStamp(requestBatch, db, me, "friendRequest");
      await requestBatch.commit();
      pushFor("friend_request", them); // out16
      await refreshSocialState(target);
    } catch (error) { console.error("Friend request failed:", error); setSocialState(current => ({ ...current, busy: false, error: error?.code === "permission-denied" ? cooldownMessage("sending a request") : (error.message || "Could not send request.") })); }
  }

  async function handleFriendRequestDecision(request, accept) {
    if (!user?.uid || !request?.fromUid) return;
    const other = request.fromUid;
    const batch = writeBatch(db);
    batch.delete(doc(db, "users", user.uid, "friendRequestsReceived", other));
    batch.delete(doc(db, "users", other, "friendRequestsSent", user.uid));
    if (accept) {
      const mine = { uid: other, displayName: request.fromName || "Member", username: request.fromUsername || "", avatarUrl: request.fromAvatarUrl || "", createdAt: serverTimestamp() };
      const theirs = { uid: user.uid, displayName: profile?.displayName || user.displayName || "Member", username: profile?.username || "", avatarUrl: profile?.avatarUrl || "", createdAt: serverTimestamp() };
      batch.set(doc(db, "users", user.uid, "friends", other), mine);
      batch.set(doc(db, "users", other, "friends", user.uid), theirs);

      // Discord-style DM list entry: accepting a request creates a conversation
      // contact for both users immediately, even before either sends a message.
      const conversationId = [user.uid, other].sort().join("_");
      // Keep inbox documents within the Firestore rules schema. The display
      // metadata is permitted here so the contact list can render immediately.
      batch.set(doc(db, "users", user.uid, "conversations", other), {
        uid: other,
        displayName: request.fromName || "Member",
        username: request.fromUsername || "",
        avatarUrl: request.fromAvatarUrl || "",
        conversationId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastMessage: "",
        unreadCount: 0
      });
      batch.set(doc(db, "users", other, "conversations", user.uid), {
        uid: user.uid,
        displayName: profile?.displayName || user.displayName || "Member",
        username: profile?.username || "",
        avatarUrl: profile?.avatarUrl || "",
        conversationId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastMessage: "",
        unreadCount: 0
      });
    }
    try { await batch.commit(); if (accept) pushFor("friend_accept", other); /* out16 */ setFriendRequests(current => current.filter(item => item.uid !== other)); }
    catch (error) { console.error("Friend request decision failed:", error); }
  }

  useEffect(() => {
    if (!user?.uid) { setFriendRequests([]); return; }
    const requestsRef = collection(db, "users", user.uid, "friendRequestsReceived");
    const unsubscribe = onSnapshot(requestsRef,
      snapshot => setFriendRequests(snapshot.docs.map(item => ({ uid: item.id, ...item.data() }))),
      error => console.error("Could not listen for friend requests:", error)
    );
    return unsubscribe;
  }, [user?.uid]);

  // Community likes/replies (users/{uid}/notifications).
  useEffect(() => {
    if (!user?.uid) { setCommunityNotifications([]); return undefined; }
    return watchNotifications(user.uid, setCommunityNotifications);
  }, [user?.uid]);
  const unreadCommunityNotifications = communityNotifications.filter(item => !item.read).length;
  // TC-54: one live listener for unread @mentions drives every red dot (tabs, coins, rooms, DMs).
  useEffect(() => startMentionFeed(user?.uid || ""), [user?.uid]);
  const [dmFocus, setDmFocus] = useState({ uid: "", key: 0 });
  const [yapOpen, setYapOpen] = useState(false); // TC-121: Yap chat panel
  // out20: live post counts for the profile headers.
  const ownPostCount = useAuthorPostCount(activePage === "profile" ? user?.uid : null);
  const publicPostCount = useAuthorPostCount(activePage === "public-profile" ? (viewingPublicProfile?.uid || viewingPublicProfile?.id) : null);
  useEffect(() => {
    if (activePage !== "notifications" || !user?.uid || !unreadCommunityNotifications) return undefined;
    const timer = setTimeout(() => markNotificationsRead(user.uid, communityNotifications.filter(item => item.type !== "mention")), 1500); // mentions stay unread until you open that chat
    return () => clearTimeout(timer);
  }, [activePage, user?.uid, unreadCommunityNotifications, communityNotifications]);

  // Your own profile is always fresh in the live-profile cache.
  useEffect(() => { if (user?.uid && profile) primeProfile(user.uid, profile); }, [user?.uid, profile]);

  // Warm the main sidebar tab chunks & Explore People/Communities caches during browser idle time.
  useEffect(() => {
    if (!user?.uid) return undefined;
    let cancelled = false;
    const warmCollection = async (colName) => {
      const mem = exploreCacheRef.current.get(colName) || readExploreLs(colName);
      if (mem) {
        exploreCacheRef.current.set(colName, mem);
        if (Date.now() - mem.loadedAt < EXPLORE_FRESH_MS) return;
      }
      try {
        const snap = await withTimeout(getDocs(query(collection(db, colName), limit(250))), 12_000, "Warmup timeout");
        if (cancelled) return;
        const rows = snap.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
        exploreCacheRef.current.set(colName, { rows, loadedAt: Date.now() });
        writeExploreLs(colName, rows);
        if (colName === "publicProfiles") for (const row of rows) primeProfile(row.id, row);
      } catch { /* silent background warmup */ }
    };
    const warm = () => {
      ["messages", "communities", "live", "rooms", "profile", "wallet", "profile-settings"].forEach(prefetchPage);
      if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        warmCollection("publicProfiles");
        warmCollection("communities");
      }
    };
    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      const id = window.requestIdleCallback(warm, { timeout: 2500 });
      return () => { cancelled = true; window.cancelIdleCallback(id); };
    }
    const t = setTimeout(warm, 1800);
    return () => { cancelled = true; clearTimeout(t); };
  }, [user?.uid]);

  // Social Hub v2: lightweight live counts (Live Streams + Voice Rooms) and incoming P2P call listener.
  useEffect(() => {
    if (!user?.uid) { setSocialCounts({ liveCount: 0, roomCount: 0 }); return undefined; }
    return watchLiveCounts(setSocialCounts);
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) { setIncomingCall(null); return undefined; }
    return watchIncomingCalls(user.uid, (call) => {
      if (call && call.id === dismissedCallIdRef.current) return;
      setIncomingCall(call);
    });
  }, [user?.uid]);

  useEffect(() => {
    if (!mobileSocialOpen) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setMobileSocialOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileSocialOpen]);

  const startCall = useCallback((callee, mode = "voice") => {
    if (!user?.uid || !callee?.uid) return;
    setOutgoingCall({ callee, mode });
  }, [user?.uid]);

  const patchOwnProfile = useCallback((patch) => setProfile((current) => (current ? { ...current, ...patch } : current)), []);
  function openCommunity(id, postId = "") {
    if (id && postId) setFocusPost(id, postId);
    setActiveCommunityId(id || null);
    setActivePage("communities");
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }

  // Live Messages list. Accepted friends are inserted here automatically.
  useEffect(() => {
    if (!user?.uid) { setMessageContacts([]); return; }
    const conversationsRef = collection(db, "users", user.uid, "conversations");
    const unsubscribe = onSnapshot(conversationsRef,
      // TC-93: read pending serverTimestamp() writes as a local estimate. Without this, right after sending a
      // message the inbox doc's updatedAt is null until the server ack, so that chat dropped to the BOTTOM of the
      // list and its time went blank, then snapped back to the top a moment later.
      snapshot => setMessageContacts(snapshot.docs.map(item => ({ uid: item.id, ...item.data({ serverTimestamps: "estimate" }) }))
        .sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0))),
      error => console.error("Could not listen for message contacts:", error)
    );
    return unsubscribe;
  }, [user?.uid]);


  // Live relationship totals. One shared listener set for the signed-in user
  // that stays on for the whole session. A failed or reloading snapshot keeps the
  // last known number instead of falling back to 0.
  function watchRelationships(uid, setStats, setFriends) {
    const unsubs = ["followers", "following", "friends"].map(kind => onSnapshot(
      collection(db, "users", uid, kind),
      snap => {
        setStats(current => (current[kind] === snap.size ? current : { ...current, [kind]: snap.size }));
        if (kind === "friends") setFriends(snap.docs.map(d => ({ uid: d.id, ...d.data() })));
      },
      err => console.error(`${kind} listener:`, err)
    ));
    return () => unsubs.forEach(unsub => unsub());
  }
  useEffect(() => {
    setOwnStats({ followers: null, following: null, friends: null });
    setOwnFriends([]);
    if (!user?.uid) return undefined;
    return watchRelationships(user.uid, setOwnStats, setOwnFriends);
  }, [user?.uid]);
  const viewedUid = viewingOther ? (viewingPublicProfile?.uid || viewingPublicProfile?.id) : null;
  useEffect(() => {
    setViewedStats({ followers: null, following: null, friends: null });
    setViewedFriends([]);
    if (!viewedUid) return undefined;
    return watchRelationships(viewedUid, setViewedStats, setViewedFriends);
  }, [viewedUid]);

  // Backfill only the signed-in user's own Messages inbox. Deferred off the critical boot path
  // and runs missing lookups in parallel instead of a serial N+1 waterfall on every open.
  const messageContactsRef = useRef([]);
  messageContactsRef.current = messageContacts;
  useEffect(() => {
    if (!user?.uid) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const friendSnap = await getDocs(collection(db, "users", user.uid, "friends"));
        if (cancelled || !friendSnap.docs.length) return;
        const existingIds = new Set(messageContactsRef.current.map((c) => c.uid));
        const missing = friendSnap.docs.filter((d) => !existingIds.has(d.id));
        if (!missing.length) return;
        await Promise.all(missing.map(async (friendDoc) => {
          if (cancelled) return;
          const friendUid = friendDoc.id;
          const ownInboxRef = doc(db, "users", user.uid, "conversations", friendUid);
          const ownInboxSnap = await getDoc(ownInboxRef);
          if (ownInboxSnap.exists() || cancelled) return;
          const publicSnap = await getDoc(doc(db, "publicProfiles", friendUid));
          const publicData = publicSnap.exists() ? publicSnap.data() : friendDoc.data();
          const conversationId = [user.uid, friendUid].sort().join("_");
          await setDoc(ownInboxRef, {
            uid: friendUid,
            displayName: publicData.displayName || publicData.username || "TrenchTalk member",
            username: publicData.username || "",
            avatarUrl: publicData.avatarUrl || "",
            conversationId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastMessage: ""
          });
        }));
      } catch (error) {
        console.error("Could not repair own friend inbox:", error);
      }
    }, 4500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [user?.uid]);

  // out16: push registration, toasts and the "Turn on notifications" pop-up live in <NotificationCenter /> (src/notifications).

  // Firebase authentication.

  useEffect(() => {

    let firstAuthEvent = true;
    let lastAuthUid = "";
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      // Splash: shown on first load (held from boot) and again after a sign-in
      // while the profile loads. Released at the end of this callback.
      const splashKey = firstAuthEvent ? "boot" : "login";
      firstAuthEvent = false;
      if (currentUser && splashKey === "login") holdSplash("login");

      // TC-49: switching accounts drops every per-user value at once, so nothing from the previous account flashes.
      const nextUid = currentUser?.uid || "";
      if (nextUid !== lastAuthUid) {
        if (lastAuthUid) {
          setProfile(null);
          setFriendRequests([]);
          setMessageContacts([]);
          setOwnStats({ followers: null, following: null, friends: null });
          setOwnFriends([]);
          setViewingPublicProfile(null);
          setSocialState({ following: false, friendStatus: "none", busy: false, error: "" });
          try { window.dispatchEvent(new CustomEvent("tt-account-changed", { detail: { from: lastAuthUid, to: nextUid } })); } catch { /* ignore */ }
        }
        lastAuthUid = nextUid;
      }
      setUser(currentUser);
      if (currentUser) rememberAccount(currentUser);



      if (currentUser) {

        try {


          // TC-105: never let a wedged connection hold the splash/loading screen forever. If the server read
          // doesn't answer in 10s, fall back to the offline cache and let the profile retry effect catch up.
          const userRef = doc(db, "users", currentUser.uid);
          let snapshot;
          try {
            snapshot = await withTimeout(getDoc(userRef), 10_000, "Profile read timed out");
          } catch (readError) {
            console.warn("Profile read from server failed, trying cache:", readError?.message || readError);
            snapshot = await getDocFromCache(userRef).catch(() => null);
          }



          const loadedProfile = snapshot?.exists() ? snapshot.data() : null;
          // TC-106: only a real answer (not a failed/offline read) counts as "no profile".
          setProfileMissingUid(snapshot && !snapshot.exists() ? currentUser.uid : "");

          // Backfill public directory entries for accounts created before this fix.
          // The document contains presentation fields only, never email or role.
          const syncKey = `tt-pub-synced-${currentUser.uid}`;
          let alreadySynced = false;
          try { alreadySynced = sessionStorage.getItem(syncKey) === "1"; } catch {}
          if (loadedProfile && !alreadySynced) {
            try { sessionStorage.setItem(syncKey, "1"); } catch {}
            const publicRef = doc(db, "publicProfiles", currentUser.uid);
            const publicFields = [
                "displayName", "username", "bio", "avatarUrl", "bannerUrl",
                "accentColor", "cardColor", "borderColor", "nameColor", "nameSize",
                "fontFamily", "avatarShape", "avatarSize", "avatarBorderColor",
                "bannerHeight", "bannerPosition", "profileTheme", "profileLayout",
                "decoration", "badgeText", "website", "twitter", "telegram"
              ];
              const publicProfile = Object.fromEntries(
                publicFields
                  .filter((field) => loadedProfile[field] !== undefined)
                  .map((field) => [field, loadedProfile[field]])
              );
            // TC-105: fire-and-forget. This write waits for the server to acknowledge it, so on a stalled
            // connection awaiting it kept the whole app stuck on the loading screen until a restart.
            setDoc(publicRef, {
              uid: currentUser.uid,
              username: loadedProfile.username || loadedProfile.usernameLower || "",
              displayName: loadedProfile.displayName || currentUser.displayName || loadedProfile.username || "TrenchTalk member",
              bio: loadedProfile.bio || "",
              avatarUrl: loadedProfile.avatarUrl || currentUser.photoURL || "",
              ...publicProfile,
              updatedAt: serverTimestamp()
            }, { merge: true }).catch((error) => console.warn("Public profile sync failed:", error));
          }

          setProfile(loadedProfile);
          setSavedAccounts((previous) => {
            const current = previous.find((item) => item.uid === currentUser.uid) || {};
            const merged = {
              ...current,
              uid: currentUser.uid,
              email: currentUser.email || current.email || "",
              displayName: loadedProfile?.displayName || currentUser.displayName || current.email?.split("@")[0] || "TrenchTalk member",
              username: loadedProfile?.username || current.username || "",
              avatarUrl: loadedProfile?.avatarUrl || currentUser.photoURL || current.avatarUrl || ""
            };
            const next = [merged, ...previous.filter((item) => item.uid !== currentUser.uid)]
              .filter((item, index, all) => item.uid && all.findIndex((entry) => entry.uid === item.uid) === index)
              .slice(0, 8);
            try { localStorage.setItem("tt-saved-accounts", JSON.stringify(next)); } catch {}
            return next;
          });

        } catch (error) {

          console.error("Profile loading error:", error);

          setProfile(null);

        }

      } else {

        setProfile(null);

      }



      setAuthLoading(false);
      releaseSplash(splashKey);
    });

    return () => { unsubscribe(); releaseSplash("login"); };

  }, []);



  // Keep account-level appearance preferences live across devices. Firestore is
  // the source of truth; CSS variables apply them across the whole application.
  useEffect(() => {
    if (!user?.uid) {
      setAppPreferences(null);
      return;
    }
    const preferencesRef = doc(db, "users", user.uid, "preferences", "app");
    return onSnapshot(preferencesRef, (snapshot) => {
      setAppPreferences(snapshot.exists() ? snapshot.data() : {});
    }, (error) => console.error("Appearance preference sync failed:", error));
  }, [user?.uid]);

  // Apply the colour theme + accessibility preferences to the whole app via
  // CSS variables on <html data-tt-theme="...">. See theme.js / App.css.
  useEffect(() => {
    applyAppearance(resolvePreferences(appPreferences));
  }, [appPreferences]);

  // Settings broadcasts changes instantly so the app re-themes without waiting
  // for the debounced Firestore save to round-trip.
  useEffect(() => {
    const onAppearance = (event) => applyAppearance(event.detail || {});
    window.addEventListener(APPEARANCE_EVENT, onAppearance);
    return () => window.removeEventListener(APPEARANCE_EVENT, onAppearance);
  }, []);

  // Live token services.

  useEffect(() => {

    const unsubscribeTrending = trendingService.subscribe((tokens) => {

      setTrendingTokens(tokens);

    });



    const unsubscribeNew = tokenService.subscribe(({ tokens, connected }) => {

      setNewTokens(tokens);

      setTokenConnected(connected);

    });



    trendingService.start();



    return () => {

      unsubscribeTrending();

      unsubscribeNew();

      trendingService.stop();

      tokenService.disconnect();

    };

  }, []);



  // Retry missing token images every ten minutes without blocking Trending.

  useEffect(() => {

    let cancelled = false;



    const refreshMissingImages = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;

      const combined = new Map();

      const sources = imageSourcesRef.current;

      const failedMints = failedImageMintsRef.current;



      [

        ...sources.newTokens,

        ...sources.trendingTokens,

        ...sources.searchResults

      ].forEach((token) => {

        if (!token?.mint) return;



        const image = token.imageUrl || token.market?.imageUrl;



        if (!image || failedMints.has(token.mint)) {

          combined.set(token.mint, token);

        }

      });



      const candidates = Array.from(combined.values());



      if (!candidates.length) return;



      try {

        let nextIndex = 0;

        const updates = new Map();



        const worker = async () => {

          while (nextIndex < candidates.length) {

            const token = candidates[nextIndex++];

            const imageUrl = await fetchTokenImage(token);



            if (imageUrl) {

              updates.set(token.mint, imageUrl);

            }

          }

        };



        await Promise.all(

          Array.from(

            { length: Math.min(5, candidates.length) },

            () => worker()

          )

        );



        if (cancelled || !updates.size) return;



        const mergeImages = (current) => current.map((token) => {

          const imageUrl = updates.get(token.mint);



          return imageUrl

            ? { ...token, imageUrl }

            : token;

        });



        setNewTokens(mergeImages);

        setTrendingTokens(mergeImages);

        setSearchResults(mergeImages);



        setFailedImageMints((current) => {

          const next = new Set(current);



          updates.forEach((_, mint) => next.delete(mint));



          return next;

        });

      } catch (error) {

        console.warn("[Token images] Refresh failed:", error);

      }

    };



    const onCoins = activePage === "explore" && exploreTab === "coins";
    if (!onCoins) return () => { cancelled = true; };
    const interval = setInterval(
      refreshMissingImages,
      IMAGE_REFRESH_INTERVAL
    );



    return () => {

      cancelled = true;

      clearInterval(interval);

    };

  }, [activePage, exploreTab]);



  function handleTokenImageError(mint) {

    if (!mint) return;



    setFailedImageMints((current) => {

      const next = new Set(current);

      next.add(mint);

      return next;

    });



    const clearBrokenImage = (current) => current.map((token) =>

      token.mint === mint

        ? {

            ...token,

            imageUrl: null,

            market: {

              ...(token.market || {}),

              imageUrl: null

            }

          }

        : token

    );



    setNewTokens(clearBrokenImage);

    setTrendingTokens(clearBrokenImage);

    setSearchResults(clearBrokenImage);

  }



  // Update the clock so tokens become visible after ten minutes — only while viewing Coins and tab is visible.
  useEffect(() => {
    if (activePage !== "explore" || exploreTab !== "coins") return undefined;
    setClock(Date.now());
    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        setClock(Date.now());
      }
    }, TOKEN_REFRESH_INTERVAL);
    return () => clearInterval(interval);
  }, [activePage, exploreTab]);



  // out32: fast coin search. 250ms debounce, stale requests aborted, results stream in as each source answers
  // (DexScreener first), contract addresses looked up directly, everything cached in coinData.js.
  useEffect(() => {
    const term = search.trim();
    if (term.length < 2 || activePage !== "explore" || exploreTab !== "coins") {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    const controller = new AbortController();
    setSearchLoading(true);
    const timer = setTimeout(() => {
      searchCoins(term, { signal: controller.signal, onUpdate: (rows) => { if (!controller.signal.aborted) { setSearchResults(rows); setSearchLoading(false); } } })
        .then((rows) => { if (!controller.signal.aborted) setSearchResults(rows); })
        .catch((error) => { if (!controller.signal.aborted && error?.name !== "AbortError") { console.error("Coin search failed:", error); setSearchResults([]); } })
        .finally(() => { if (!controller.signal.aborted) setSearchLoading(false); });
    }, 250);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [search, activePage, exploreTab]);

  // Load each Explore collection with in-memory + localStorage SWR cache (0ms render, silent refresh).
  // Search is performed against the cached rows in memory, not by rereading Firestore.
  useEffect(() => {
    if (activePage !== "explore" || exploreTab === "coins") {
      setExploreError("");
      setExploreLoading(false);
      return;
    }

    let cancelled = false;

    const collectionName =
      exploreTab === "trending"
        ? "posts"
        : exploreTab === "people"
          ? "publicProfiles"
          : "communities";

    const filterPeople = (list) => list.filter((item) => item.id !== user?.uid && !isBotProfile(item) && !isIncognito(item)); // TC-102

    async function loadExploreCollection() {
      let cached = exploreCacheRef.current.get(collectionName);
      if (!cached && (collectionName === "publicProfiles" || collectionName === "communities")) {
        cached = readExploreLs(collectionName);
        if (cached) exploreCacheRef.current.set(collectionName, cached);
      }
      const hasWarm = Boolean(cached?.rows?.length);
      const cacheIsFresh = Boolean(cached && Date.now() - cached.loadedAt < EXPLORE_FRESH_MS);

      setExploreError("");
      if (hasWarm) {
        const warmRows = exploreTab === "people" ? filterPeople(cached.rows) : cached.rows;
        setExploreSourceRows(warmRows);
        setExploreLoading(false);
        if (cacheIsFresh && exploreReload === 0) return;
      } else {
        setExploreSourceRows([]);
        setExploreResults([]);
        setExploreLoading(true);
      }

      try {
        // Hard cap the number of documents read per collection load.
        const collectionQuery = query(
          collection(db, collectionName),
          limit(250)
        );

        // TC-105: a wedged read used to leave Explore on "Loading..." until the app was restarted.
        const snapshot = await withTimeout(getDocs(collectionQuery), 15_000, "Explore load timed out");
        const rawRows = snapshot.docs.map((entry) => ({
          id: entry.id,
          ...entry.data()
        }));

        exploreCacheRef.current.set(collectionName, {
          rows: rawRows,
          loadedAt: Date.now()
        });
        writeExploreLs(collectionName, rawRows);
        if (collectionName === "publicProfiles") {
          for (const row of rawRows) primeProfile(row.id, row);
        }

        if (!cancelled) {
          setExploreSourceRows(exploreTab === "people" ? filterPeople(rawRows) : rawRows);
        }
      } catch (error) {
        console.error(`Explore ${exploreTab} lookup failed:`, error);

        if (!cancelled && !hasWarm) {
          setExploreSourceRows([]);
          setExploreResults([]);
          const treatAsEmpty = isMissingCollectionError(error) && exploreTab !== "people";
          setExploreError(treatAsEmpty ? "" : "retry");
        }
      } finally {
        if (!cancelled) setExploreLoading(false);
      }
    }

    loadExploreCollection();

    return () => {
      cancelled = true;
    };
  }, [activePage, exploreTab, user?.uid, exploreReload]);

  // Filter and sort cached Explore data locally as the user types.
  useEffect(() => {
    if (activePage !== "explore" || exploreTab === "coins") return;

    const term = search.trim().toLowerCase();
    let rows = [...exploreSourceRows];

    if (term) {
      rows = rows.filter((item) => {
        const fields =
          exploreTab === "trending"
            ? [
                item.text,
                item.authorName,
                item.authorUsername,
                ...(Array.isArray(item.coinTags) ? item.coinTags.map((t) => `$${t}`) : []),
                item.content,
                item.body,
                item.username,
                item.user,
                item.displayName,
                item.name,
                item.community
              ]
            : exploreTab === "people"
              ? [item.username, item.displayName, item.name, item.bio]
              : [
                  item.name,
                  item.title,
                  item.description,
                  item.slug,
                  item.handle
                ];

        return fields.some((value) =>
          String(value || "").toLowerCase().includes(term)
        );
      });
    }

    if (exploreTab === "trending") {
      const engagement = (item) =>
        Number(item.likeCount ?? item.likesCount ?? item.likes ?? 0) +
        Number(item.replyCount ?? item.commentsCount ?? item.comments ?? 0) * 2 +
        Number(item.repostCount ?? item.repostsCount ?? item.reposts ?? 0) * 2;

      rows.sort((a, b) => engagement(b) - engagement(a));
    } else {
      rows.sort((a, b) =>
        String(
          a.displayName || a.name || a.username || a.title || ""
        ).localeCompare(
          String(
            b.displayName || b.name || b.username || b.title || ""
          )
        )
      );
    }

    setExploreResults(rows);
  }, [activePage, exploreTab, search, exploreSourceRows]);

  const username =

    profile?.username ||

    user?.displayName ||

    user?.email?.split("@")[0] ||

    "member";



  const displayName = profile?.displayName || username;



  async function handleLogout() {

    try {

      await signOut(auth);

    } catch (error) {

      console.error("Logout error:", error);

    }

  }



  // ---- out10: Terms acceptance, first-login tutorial and legal pages ----
  // A brand-new account's users/{uid} doc is written just after sign-in, so the
  // first profile read can miss it. Retry a couple of times before giving up.
  useEffect(() => {
    setProfileRetryDone(false);
    if (!user?.uid || authLoading) return undefined;
    if (profile) { setProfileRetryDone(true); return undefined; }
    let cancelled = false;
    let attempt = 0;
    let timer;
    const tryLoad = async () => {
      attempt += 1;
      try {
        const snapshot = await withTimeout(getDoc(doc(db, "users", user.uid)), 10_000, "Profile retry timed out"); // TC-105
        if (cancelled) return;
        if (snapshot.exists()) { setProfile(snapshot.data()); setProfileMissingUid(""); return; }
        if (!cancelled) setProfileMissingUid(user.uid); // TC-106
      } catch (error) { console.warn("Profile retry failed:", error); }
      if (cancelled) return;
      if (attempt < 3) timer = setTimeout(tryLoad, 1500 * attempt);
      else setProfileRetryDone(true);
    };
    timer = setTimeout(tryLoad, 1200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [user?.uid, authLoading, Boolean(profile), profileReloadKey]);

  useEffect(() => { setTermsAcceptedLocal(user?.uid ? readLocal(termsStorageKey(user.uid)) || "" : ""); }, [user?.uid]);

  const needsTerms = Boolean(user?.uid && profile && profile.acceptedTermsVersion !== LEGAL_VERSION && termsAcceptedLocal !== LEGAL_VERSION);

  useEffect(() => {
    if (!user?.uid || needsTerms) return undefined;
    if (!profile && !profileRetryDone) return undefined;
    if (profile?.onboardingCompleted === true || readLocal(onboardingStorageKey(user.uid))) return undefined;
    const timer = setTimeout(() => setShowOnboarding(true), 700);
    return () => clearTimeout(timer);
  }, [user?.uid, needsTerms, profile?.onboardingCompleted, Boolean(profile), profileRetryDone]);

  async function acceptTerms() {
    if (!user?.uid) return;
    writeLocal(termsStorageKey(user.uid), LEGAL_VERSION);
    setTermsAcceptedLocal(LEGAL_VERSION);
    setProfile(current => current ? { ...current, acceptedTermsVersion: LEGAL_VERSION } : current);
    try { await updateDoc(doc(db, "users", user.uid), { acceptedTermsVersion: LEGAL_VERSION, acceptedAt: serverTimestamp() }); }
    catch (error) { console.warn("Could not save Terms acceptance to your account (saved on this device):", error); }
  }

  function completeOnboarding(reason) {
    setShowOnboarding(false);
    if (!user?.uid) return;
    writeLocal(onboardingStorageKey(user.uid), reason || "completed");
    if (profile?.onboardingCompleted === true) return;
    setProfile(current => current ? { ...current, onboardingCompleted: true } : current);
    updateDoc(doc(db, "users", user.uid), { onboardingCompleted: true, onboardingCompletedAt: serverTimestamp() })
      .catch(error => console.warn("Could not save tutorial progress to your account (saved on this device):", error));
  }

  function openLegal(id = "terms") {
    setLegalDoc(id);
    setMobileSidebarOpen(false);
    navigate("legal");
  }

  // Remember where you came from so closing Settings returns you there (like Discord).
  const returnPageRef = useRef("home");
  const premiumBackRef = useRef("home"); // TC-48
  // out29: admins (@trenchtalk + green team badge) and lock/ban state. The rules enforce
  // both; this only decides what to show.
  const myLiveProfile = useLiveProfile(user?.uid);
  const isStaff = isStaffProfile(user?.uid, myLiveProfile.verified);
  const [moderation, setModeration] = useState(null);
  const [moderationTick, setModerationTick] = useState(0);
  const [adminFocusUid, setAdminFocusUid] = useState("");
  useEffect(() => watchModeration(user?.uid, setModeration), [user?.uid]);
  const restriction = restrictionOf(moderation);
  useEffect(() => {
    if (restriction?.kind !== "locked") return undefined;
    const t = setTimeout(() => setModerationTick((n) => n + 1), Math.min(2_147_000_000, Math.max(1000, restriction.until - Date.now() + 500)));
    return () => clearTimeout(t);
  }, [restriction?.kind, restriction?.until, moderationTick]);
  useEffect(() => { if (activePage === "premium" && !PREMIUM_ENABLED) setActivePage("home"); }, [activePage]); // TC-100: old ?page=premium links land on Home
  useEffect(() => { if (activePage === "admin" && !isStaff && myLiveProfile.uid && getCachedProfile(user?.uid)) setActivePage("home"); }, [activePage, isStaff]); // eslint-disable-line react-hooks/exhaustive-deps
  function openAdminFor(uid) { setAdminFocusUid(uid); navigate("admin"); }
  // TC-46: TrenchTalk Premium. Any locked perk fires "tt:open-premium" to open the Premium page.
  const watchlist = useWatchlist();
  const [splitView, setSplitView] = useState(() => { try { return localStorage.getItem("tt-split-view") === "1"; } catch { return false; } }); // TC-47
  useEffect(() => { try { localStorage.setItem("tt-split-view", splitView ? "1" : "0"); } catch { /* ignore */ } }, [splitView]);
  const [premiumFocus, setPremiumFocus] = useState("");
  const eventStateRef = useRef({});
  eventStateRef.current = { user, communityNotifications, navigate, openCommunity, openPostDetail };
  useEffect(() => {
    const open = (e) => { if (!PREMIUM_ENABLED) return; setPremiumFocus(e?.detail?.focus || ""); setMobileSidebarOpen(false); eventStateRef.current.navigate("premium"); }; // TC-100
    window.addEventListener("tt:open-premium", open);
    // TC-47: call cards (feed, profiles) open the coin sheet from anywhere.
    const coin = (e) => {
      if (!e?.detail?.mint) return;
      // TC-59: a just-launched coin may not be on DexScreener yet; fill in the stored TrenchTalk launch metadata.
      getDoc(doc(db, "trenchtalkLaunches", e.detail.mint)).then((snap) => {
        if (!snap.exists()) { setOpenCoin(e.detail); return; }
        const row = { ...snap.data(), mint: snap.data().mint || snap.id };
        setOpenCoin({ ...launchToCoin(row), ...Object.fromEntries(Object.entries(e.detail).filter(([, v]) => v != null && v !== "")), chainId: e.detail.chainId || "solana" });
      }).catch(() => setOpenCoin(e.detail));
    };
    window.addEventListener("tt:open-coin", coin);
    // TC-54: "mentioned you" toast / notification -> straight to that coin chat, community room or DM.
    const mention = async (e) => {
      const id = e?.detail?.id;
      const { user: u, communityNotifications: cn, navigate: nav, openCommunity: oc, openPostDetail: op } = eventStateRef.current;
      if (!id || !u?.uid) return;
      let n = e.detail.surface ? e.detail : getUnreadMentions().find(item => item.id === id) || cn.find(item => item.id === id);
      if (!n) { try { const snap = await getDoc(doc(db, "users", u.uid, "notifications", id)); n = snap.exists() ? { id, ...snap.data() } : null; } catch { n = null; } }
      if (!n || n.type !== "mention") return;
      markMentionRead(u.uid, id);
      setMobileSidebarOpen(false);
      if (n.surface === "coin") {
        const cg = n.coinChain === "coingecko";
        setOpenCoin({ ...(cg ? { source: "coingecko", coinId: n.coinAddress } : { chainId: n.coinChain }), mint: n.coinAddress, symbol: n.coinSymbol || "", name: n.coinSymbol || "", openTab: "chat" });
      } else if (n.surface === "community" && n.communityId) oc(n.communityId, n.messageId || "");
      else if (n.surface === "dm" && n.fromUid) { setDmFocus({ uid: n.fromUid, key: Date.now() }); nav("messages"); }
      else if (n.surface === "post" && n.postId) op(n.postId); // TC-104: @mention in a comment -> that post
    };
    window.addEventListener("tt:open-mention", mention);
    return () => { window.removeEventListener("tt:open-premium", open); window.removeEventListener("tt:open-coin", coin); window.removeEventListener("tt:open-mention", mention); };
  }, []);
  // Dev-only hook for the box screenshot tests (stripped from production builds).
  if (import.meta.env.DEV && typeof window !== "undefined") window.__ttNavigate = (page) => navigate(page);
  function navigate(page) {
    if (page === "social") {
      setToolsHubOpen(false);
      if (typeof window !== "undefined" && window.matchMedia("(max-width: 750px)").matches) {
        setMobileToolsOpen(false);
        setMobileSocialOpen((open) => !open);
      } else {
        setSocialHubOpen(true);
      }
      return;
    }
    if (page === "tools") {
      // Tools Hub: slide in the bento on desktop, morph the bottom bar on phones.
      loadToolsPage().catch(() => {});
      setSocialHubOpen(false);
      if (typeof window !== "undefined" && window.matchMedia("(max-width: 750px)").matches) {
        setMobileSocialOpen(false);
        setMobileToolsOpen(true);
        if (!TOOLS_PAGES.includes(activePage)) setActivePage("tools-search");
      } else {
        setToolsHubOpen(true);
      }
      return;
    }
    if (SOCIAL_HUB_PAGES.includes(page)) {
      setSocialHubOpen(true);
    } else {
      setMobileSocialOpen(false);
    }
    if (TOOLS_PAGES.includes(page)) {
      setToolsHubOpen(true);
      setMobileToolsOpen(true);
    } else {
      setMobileToolsOpen(false);
    }
    if (page === "premium" && activePage !== "premium") premiumBackRef.current = activePage; // TC-48: sheet close goes back
    if (page === "profile-settings" && activePage !== "profile-settings") returnPageRef.current = activePage === "wallet" ? "profile" : activePage;
    if (page === "communities" && activePage === "communities") setActiveCommunityId(null);
    setActivePage(page);
    if (typeof window !== "undefined" && page !== activePage) window.scrollTo({ top: 0 });
  }

  // Open anyone's public profile from anywhere (Messages, communities, friends,
  // notifications…). Your own uid opens your own profile. Always reads the live
  // publicProfiles doc so names/avatars are never stale copies.
  const publicReturnRef = useRef("explore");
  async function openPublicProfile(target) {
    const uid = typeof target === "string" ? target : (target?.uid || target?.id);
    if (!uid) return;
    if (uid === user?.uid) { navigate("profile"); return; }
    if (activePage !== "public-profile") publicReturnRef.current = activePage;
    const seed = typeof target === "object" && target ? target : getCachedProfile(uid);
    // TC-106: keep the name/handle we already know (DM contact copy, live cache) as a fallback.
    const known = { ...(getCachedProfile(uid) || {}), ...(seed || {}) };
    setViewingPublicProfile({ ...known, id: uid, uid });
    setActivePage("public-profile");
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
    try {
      const latest = await getDoc(doc(db, "publicProfiles", uid));
      if (latest.exists()) {
        const data = latest.data() || {};
        // TC-106: a public doc missing its name/handle must not blank out a name we already know.
        const merged = { ...known, ...data };
        if (!data.displayName && known.displayName) merged.displayName = known.displayName;
        if (!data.username && known.username) merged.username = known.username;
        setViewingPublicProfile({ ...merged, id: uid, uid });
      }
    } catch (error) {
      console.warn("Could not refresh public profile:", error);
    }
  }



  function handleCreatePick(kind) {
    setCreateMenuOpen(false);
    setFabMenuOpen(false);
    setMobileSidebarOpen(false);
    if (kind === "post") openPost();
    else if (kind === "community") { setActiveCommunityId(null); setActivePage("communities"); setOpenCreateCommunity(true); if (typeof window !== "undefined") window.scrollTo({ top: 0 }); }
    else if (kind === "memecoin") setMemecoinOpen(true);
  }

  function openPost() {
    // Phones get the full-screen composer; desktop focuses the one at the top of Home.
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 750px)").matches) { navigate("create"); return; }
    setActivePage("home");
    setTimeout(() => {
      document.querySelector(".tt-feed .tt-composer textarea")?.focus();
    }, 100);
  }



  // out20: open one post (and its replies). Back returns to wherever you came from.
  function openPostDetail(id, { reply = false } = {}) {
    if (!id) return;
    if (activePage !== "post") postReturnRef.current = activePage;
    setActivePost({ id, reply });
    setActivePage("post");
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }
  function closePostDetail() {
    const back = postReturnRef.current && postReturnRef.current !== "post" ? postReturnRef.current : "home";
    setActivePage(back);
  }
  // out20: Android back button walks back inside the app (drawer, open chat, post, page) before leaving it.
  const backStateRef = useRef({});
  backStateRef.current = { activePage, mobileSidebarOpen, mobileSocialOpen, mobileToolsOpen, activeCommunityId };
  useEffect(() => registerNativeBack(() => {
    const st = backStateRef.current;
    if (st.mobileSocialOpen) { setMobileSocialOpen(false); return true; }
    if (st.mobileToolsOpen) { setMobileToolsOpen(false); return true; }
    if (st.mobileSidebarOpen) { setMobileSidebarOpen(false); return true; }
    const chatBack = document.querySelector(".ttdm-mobile-back");
    if (chatBack && chatBack.offsetParent !== null) { chatBack.click(); return true; }
    if (st.activePage === "post") { closePostDetail(); return true; }
    if (st.activePage === "communities" && st.activeCommunityId) { setActiveCommunityId(null); return true; }
    if (st.activePage && st.activePage !== "home") { setActivePage("home"); return true; }
    return false;
  }), []); // eslint-disable-line react-hooks/exhaustive-deps




 // Only show Shrine-detected tokens after ten minutes.

// Display the 15 newest eligible tokens.

const visibleNewTokens = useMemo(() => {

  return newTokens

    .filter((token) => {

      if (token.source !== "shrine") return false;



      const detectedAt = Number(

        token.detectedAtMs ||

        token.receivedAt ||

        (Number(token.timestamp) > 0

          ? Number(token.timestamp) * 1000

          : 0)

      );



      return (

        detectedAt > 0 &&

        clock - detectedAt >= NEW_TOKEN_DELAY

      );

    })

    .sort(

      (a, b) =>

        Number(b.detectedAtMs || 0) -

        Number(a.detectedAtMs || 0)

    )

    .slice(0, 15);

}, [newTokens, clock]);



useEffect(() => {

  let cancelled = false;



  const loadNewTokenMarketData = async () => {

    if (visibleNewTokens.length === 0) {

      setEnrichedNewTokens([]);

      return;

    }



    try {

      const enriched = await enrichTokens(visibleNewTokens, {

        includeMetadata: false,

      });



      if (!cancelled) {

        setEnrichedNewTokens(enriched);

      }

    } catch (error) {

      console.error("Failed to load New token market data:", error);



      if (!cancelled) {

        setEnrichedNewTokens((current) =>

          current.length > 0 ? current : visibleNewTokens

        );

      }

    }

  };



  loadNewTokenMarketData();



  return () => {

    cancelled = true;

  };

}, [visibleNewTokens]);



  const filteredNewTokens = useMemo(() => {

  if (search.trim()) return searchResults;



  return enrichedNewTokens.length > 0

    ? enrichedNewTokens

    : visibleNewTokens;

}, [search, searchResults, enrichedNewTokens, visibleNewTokens]);



  useEffect(() => {
    if (activePage !== "explore" || exploreTab !== "coins" || coinsView !== "trenchtalk" || !ttLaunches.list.length) return undefined;
    let live = true;
    const load = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      lookupTokens("solana", ttLaunches.list.map(r => r.mint), { ttl: 30_000 })
        .then(coins => {
          const map = Object.fromEntries(coins.map(c => [String(c.mint).toLowerCase(), c]));
          writeTtLiveLs(map);
          if (live) setTtLive(map);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 45_000);
    return () => { live = false; clearInterval(timer); };
  }, [activePage, exploreTab, coinsView, ttLaunches.list]);
  const ttLaunchCoins = useMemo(() => ttLaunches.list.map(row => launchToCoin(row, ttLive[String(row.mint).toLowerCase()])), [ttLaunches.list, ttLive]);

  const filteredTrendingTokens = useMemo(() => {

    // out32: search results keep their relevance order (exact ticker, real volume, market cap).
    if (search.trim() && activePage === "explore" && exploreTab === "coins") return searchResults.map(t => (findLaunch(ttLaunches, t) ? { ...t, ttLaunch: findLaunch(ttLaunches, t) } : t));
    if (coinsView === "trenchtalk" && activePage === "explore" && exploreTab === "coins") return ttLaunchCoins;
    const source = trendingTokens.map(t => (findLaunch(ttLaunches, t) ? { ...t, ttLaunch: findLaunch(ttLaunches, t) } : t));



    return [...source].sort((a, b) => {

      const volumeDifference =

        Number(b.market?.volume24h || 0) -

        Number(a.market?.volume24h || 0);



      if (volumeDifference !== 0) return volumeDifference;



      return (

        Number(b.market?.liquidity || 0) -

        Number(a.market?.liquidity || 0)

      );

    });

  }, [search, searchResults, trendingTokens, activePage, exploreTab, coinsView, ttLaunches, ttLaunchCoins]);



  if (authLoading) {
    // The animated splash (components/Splash.jsx) is drawn on top of this.
    return <div className="tt-loading" aria-hidden="true" />;
  }



  // Public visitors see the countdown.

  // The admin passcode unlocks the login screen.

  if (!user) {

    return <Suspense fallback={<div className="tt-loading" aria-hidden="true" />}><Login /></Suspense>

  }

  // out29: locked or banned accounts only see the lock screen.
  // TC-90: email/password accounts must verify their email before they can enter or use the app.
  if (needsEmailVerification(auth.currentUser?.uid === user.uid ? auth.currentUser : user, profile)) {
    return <EmailVerifyGate key={"vg-" + user.uid} user={user} onVerified={() => setEmailVerifyTick((n) => n + 1)} />;
  }

  if (restriction) return <LockScreen restriction={restriction} username={profile?.username} onLogout={handleLogout} />;

  // TC-106: a signed-in account with no users/{uid} doc never finished sign-up (Google sign-in creates the
  // auth account first; the username step used to live inside <Login/>, which unmounts once signed in).
  // Such accounts could use the app with no name/handle, so others saw "member" / "@member" on their profile.
  // Send them to the "Choose a username" step, which creates users/{uid}, usernames/{name} and publicProfiles/{uid}.
  if (!profile && profileMissingUid === user.uid) {
    if (!profileRetryDone) return <div className="tt-loading" aria-hidden="true" />;
    return (
      <Suspense fallback={<div className="tt-loading" aria-hidden="true" />}>
      <Login
        key={"finish-" + user.uid}
        finishProfileFor={auth.currentUser?.uid === user.uid ? auth.currentUser : user}
        onProfileFinished={async () => {
          try {
            const snap = await getDoc(doc(db, "users", user.uid));
            if (snap.exists()) { setProfile(snap.data()); setProfileMissingUid(""); }
          } catch (error) { console.warn("Profile reload after username step failed:", error); }
          setProfileReloadKey((k) => k + 1);
        }}
      />
      </Suspense>
    );
  }



  const unreadMessageCount = messageContacts.reduce((total, contact) => total + Math.max(0, Number(contact.unreadCount) || 0), 0);

  const pageTitles = {

    home: "Welcome to TrenchTalk",

    feed: "Your feed",

    explore: "Explore",

    notifications: "Notifications",

    messages: "Messages",

    communities: "Communities",

    live: "Live Streams",

    rooms: "Voice & Video Rooms",

    bookmarks: "Saved posts",

    profile: "Your profile",
    "profile-customisation": "Profile customisation",
    admin: "Admin",
    premium: "TrenchTalk Premium",
    legal: "Legal & safety",

  };



  return (

    <div className={`tt-dashboard tt-on-${activePage} ${desktopSidebarCollapsed ? "tt-sidebar-collapsed" : ""} ${mobileSidebarOpen ? "tt-drawer-open" : ""}`}>

      {/* SIDEBAR — fixed full-height rail on desktop, slide-out drawer on phones */}
      <aside className={`tt-sidebar ${mobileSidebarOpen ? "tt-sidebar-open" : ""}`} aria-label="Main navigation">
        <button
          type="button"
          className="tt-brand"
          title={desktopSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={() => {
            if (window.matchMedia("(max-width: 750px)").matches) {
              setMobileSidebarOpen(false);
              navigate("home");
            } else {
              setDesktopSidebarCollapsed((collapsed) => !collapsed);
            }
          }}
        >
          <span className="tt-brand-mark" aria-hidden="true" />
          <span className="tt-brand-name">TRENCH<span>TALK</span></span>
        </button>

        <div className={`tt-nav-stage ${socialHubOpen ? "is-social" : ""} ${toolsHubOpen ? "is-tools" : ""}`}>
          <nav className="tt-navigation tt-nav-panel tt-nav-panel--main" aria-hidden={socialHubOpen || toolsHubOpen}>
            {(isStaff ? [...navigation, { id: "admin", icon: "shield", label: "Admin" }] : navigation).map((item) => {
              const isSocialActive = item.id === "social" && SOCIAL_HUB_PAGES.includes(activePage);
              const isToolsActive = item.id === "tools" && TOOLS_PAGES.includes(activePage);
              const isHub = item.id === "social" || item.id === "tools";
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  tabIndex={socialHubOpen || toolsHubOpen ? -1 : 0}
                  aria-current={activePage === item.id || isSocialActive || isToolsActive ? "page" : undefined}
                  aria-expanded={item.id === "social" ? socialHubOpen : item.id === "tools" ? toolsHubOpen : undefined}
                  className={`tt-nav-item ${item.id === "premium" ? "is-premium" : ""} ${activePage === item.id || isSocialActive || isToolsActive ? "active" : ""}`}
                  data-tour={item.id === "bookmarks" ? "saved" : item.id}
                  onPointerEnter={() => item.id === "social" ? SOCIAL_HUB_PAGES.forEach(prefetchPage) : prefetchPage(item.id)}
                  onFocus={() => item.id === "social" ? SOCIAL_HUB_PAGES.forEach(prefetchPage) : prefetchPage(item.id)}
                  onClick={() => {
                    if (item.id === "social") {
                      SOCIAL_HUB_PAGES.forEach(prefetchPage);
                      setToolsHubOpen(false);
                      setSocialHubOpen(true);
                    } else if (item.id === "tools") {
                      prefetchPage("tools-search");
                      setSocialHubOpen(false);
                      setToolsHubOpen(true);
                    } else {
                      navigate(item.id);
                      setMobileSidebarOpen(false);
                    }
                  }}
                >
                  <span className="tt-nav-icon">
                    <Icon name={item.icon} />
                    {item.id === "explore" && <MentionDot match={n => n.surface === "coin"} className="is-nav" label="You were mentioned in a coin chat" />}
                    {item.id === "social" && !unreadMessageCount && <MentionDot match={n => n.surface === "dm" || n.surface === "community"} className="is-nav" label="You were mentioned in Social" />}
                    {item.id === "notifications" && friendRequests.length + unreadCommunityNotifications > 0 && (
                      <span className="tt-nav-badge" aria-label={`${friendRequests.length + unreadCommunityNotifications} unread notifications`}>
                        {friendRequests.length + unreadCommunityNotifications > 99 ? "99+" : friendRequests.length + unreadCommunityNotifications}
                      </span>
                    )}
                    {item.id === "social" && unreadMessageCount > 0 && (
                      <span className="tt-nav-badge" aria-label={`${unreadMessageCount} unread messages`}>
                        {unreadMessageCount > 99 ? "99+" : unreadMessageCount}
                      </span>
                    )}
                  </span>
                  <span className="tt-nav-label">{item.label}</span>
                  {isHub && (
                    <span className="tt-nav-chevron" aria-hidden="true">
                      <Icon name="chevron" size={16} stroke={2.2} />
                    </span>
                  )}
                </button>
              );
            })}
            {/* TC-121: Yap, the carrier pigeon AI */}
            <YapLauncher variant="sidebar" onClick={() => { setYapOpen(true); setMobileSidebarOpen(false); }} />
          </nav>

          <div className="tt-nav-panel tt-nav-panel--social" aria-label="Social Hub" aria-hidden={!socialHubOpen}>
            <div className="tt-hub-head">
              <button
                type="button"
                className="tt-hub-back-btn"
                title="Back to main navigation"
                aria-label="Back to main navigation"
                tabIndex={socialHubOpen ? 0 : -1}
                onClick={() => setSocialHubOpen(false)}
              >
                <Icon name="back" size={16} stroke={2.4} />
              </button>
              <span className="tt-hub-title">Social Hub</span>
              <span className={`tt-hub-head-pill ${socialCounts.liveCount > 0 ? "is-live" : ""}`}>
                {socialCounts.liveCount > 0 ? (
                  <><span className="tt-hub-head-dot" />{socialCounts.liveCount} live</>
                ) : (
                  "4"
                )}
              </span>
            </div>

            <div className="tt-hub-bento">
              {[
                { id: "messages", layout: "is-wide is-messages", icon: "mail", title: "Messages", label: "Messages" },
                { id: "live", layout: "is-square is-live", icon: "live", title: "Live Streams", label: "Live" },
                { id: "rooms", layout: "is-square is-rooms", icon: "headphones", title: "Voice Rooms", label: "Rooms" },
                { id: "communities", layout: "is-wide is-communities", icon: "users", title: "Communities", label: "Communities" },
              ].map((tile) => {
                const isActive = activePage === tile.id;
                const isWide = tile.layout.includes("is-wide");
                const liveOn = tile.id === "live" && socialCounts.liveCount > 0;
                const roomsOn = tile.id === "rooms" && socialCounts.roomCount > 0;
                const msgOn = tile.id === "messages" && unreadMessageCount > 0;
                const hasCall = Boolean(incomingCall || outgoingCall);
                const connectedHere =
                  (tile.id === "live" && hasActiveStream) ||
                  (tile.id === "rooms" && hasActiveRoom) ||
                  (tile.id === "messages" && hasCall);
                return (
                  <button
                    key={tile.id}
                    type="button"
                    title={tile.title}
                    tabIndex={socialHubOpen ? 0 : -1}
                    aria-current={isActive ? "page" : undefined}
                    className={`tt-bento-card ${tile.layout} ${isActive ? "active" : ""} ${connectedHere ? "is-connected" : ""}`}
                    onPointerEnter={() => prefetchPage(tile.id)}
                    onFocus={() => prefetchPage(tile.id)}
                    onClick={() => { navigate(tile.id); setMobileSidebarOpen(false); }}
                  >
                    {isWide ? (
                      <>
                        <span className="tt-bento-glyph">
                          <Icon name={tile.icon} size={23} stroke={2} />
                          {tile.id === "communities" && <MentionDot match={n => n.surface === "community"} className="is-nav" />}
                          {tile.id === "messages" && !msgOn && <MentionDot match={n => n.surface === "dm"} className="is-nav" />}
                        </span>
                        <span className="tt-bento-label">{tile.label}</span>
                        {tile.id === "messages" && hasCall ? (
                          <span className="tt-bento-session-pill is-call" aria-label="In active call">
                            <span className="tt-hub-room-dot" />In Call
                          </span>
                        ) : msgOn ? (
                          <span className="tt-bento-badge" aria-label={`${unreadMessageCount} unread messages`}>
                            {unreadMessageCount > 99 ? "99+" : unreadMessageCount}
                          </span>
                        ) : (
                          <span className="tt-bento-arrow" aria-hidden="true">
                            <Icon name="chevron" size={16} stroke={2.2} />
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="tt-bento-top">
                          <span className="tt-bento-glyph">
                            <Icon name={tile.icon} size={26} stroke={1.95} />
                          </span>
                          {tile.id === "live" && (
                            hasActiveStream ? (
                              <span className="tt-bento-session-pill is-live" aria-label="Watching or hosting live stream">
                                <span className="tt-hub-live-dot" />On Air
                              </span>
                            ) : liveOn ? (
                              <span className="tt-bento-badge is-live" aria-label={`${socialCounts.liveCount} live streams`}>
                                <span className="tt-hub-live-dot" />{socialCounts.liveCount}
                              </span>
                            ) : (
                              <span className="tt-bento-live-dot" aria-hidden="true" />
                            )
                          )}
                          {tile.id === "rooms" && (
                            hasActiveRoom ? (
                              <span className="tt-bento-session-pill is-room" aria-label="Connected to open room">
                                <span className="tt-hub-room-dot" />In Room
                              </span>
                            ) : roomsOn ? (
                              <span className="tt-bento-badge is-rooms" aria-label={`${socialCounts.roomCount} open rooms`}>
                                <span className="tt-hub-room-dot" />{socialCounts.roomCount}
                              </span>
                            ) : (
                              <span className="tt-bento-arrow" aria-hidden="true">
                                <Icon name="chevron" size={15} stroke={2.2} />
                              </span>
                            )
                          )}
                        </div>
                        <span className="tt-bento-label">{tile.label}</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="tt-hub-divider" aria-hidden="true" />

            <div className="tt-hub-actions">
              <button
                type="button"
                className="tt-hub-action-pill is-golive"
                tabIndex={socialHubOpen ? 0 : -1}
                onPointerEnter={() => prefetchPage("live")}
                onClick={() => {
                  setOpenLiveStudio(true);
                  navigate("live");
                  setMobileSidebarOpen(false);
                }}
              >
                <span className="tt-hub-action-dot" aria-hidden="true" />
                <span>Go Live</span>
              </button>
              <button
                type="button"
                className="tt-hub-action-pill is-room"
                tabIndex={socialHubOpen ? 0 : -1}
                onPointerEnter={() => prefetchPage("rooms")}
                onClick={() => {
                  setOpenCreateRoom(true);
                  navigate("rooms");
                  setMobileSidebarOpen(false);
                }}
              >
                <Icon name="plus" size={14} stroke={2.5} />
                <span>Start Room</span>
              </button>
            </div>
          </div>

          <div className="tt-nav-panel tt-nav-panel--social tt-nav-panel--tools" aria-label="Tools Hub" aria-hidden={!toolsHubOpen}>
            <div className="tt-hub-head">
              <button
                type="button"
                className="tt-hub-back-btn"
                title="Back to main navigation"
                aria-label="Back to main navigation"
                tabIndex={toolsHubOpen ? 0 : -1}
                onClick={() => setToolsHubOpen(false)}
              >
                <Icon name="back" size={16} stroke={2.4} />
              </button>
              <span className="tt-hub-title">Tools Hub</span>
              <span className="tt-hub-head-pill">4</span>
            </div>

            <div className="tt-hub-bento">
              {[
                { id: "tools-search", layout: "is-wide is-tool", icon: "search", title: "TrenchSearch — crypto-only search", label: "Search", word: "SEARCH" },
                { id: "tools-scan", layout: "is-square is-tool", icon: "shield", title: "TrenchScan — rug & CA safety scanner", label: "Scan", word: "SCAN" },
                { id: "tools-track", layout: "is-square is-tool", icon: "trending", title: "TrenchTrack — wallet tracker", label: "Track", word: "TRACK" },
                { id: "tools-calc", layout: "is-wide is-tool", icon: "calc", title: "TrenchCalc — PnL & market-cap calculator", label: "Calc", word: "CALC" },
              ].map((tile) => {
                const isActive = activePage === tile.id;
                const isWide = tile.layout.includes("is-wide");
                return (
                  <button
                    key={tile.id}
                    type="button"
                    title={tile.title}
                    tabIndex={toolsHubOpen ? 0 : -1}
                    aria-current={isActive ? "page" : undefined}
                    className={`tt-bento-card ${tile.layout} ${isActive ? "active" : ""}`}
                    onPointerEnter={() => prefetchPage(tile.id)}
                    onFocus={() => prefetchPage(tile.id)}
                    onClick={() => { navigate(tile.id); setMobileSidebarOpen(false); }}
                  >
                    {isWide ? (
                      <>
                        <span className="tt-bento-glyph"><Icon name={tile.icon} size={23} stroke={2} /></span>
                        <span className="tt-bento-label">{tile.label}<small className="tt-bento-sub">TRENCH{tile.word}</small></span>
                        <span className="tt-bento-arrow" aria-hidden="true"><Icon name="chevron" size={16} stroke={2.2} /></span>
                      </>
                    ) : (
                      <>
                        <div className="tt-bento-top">
                          <span className="tt-bento-glyph"><Icon name={tile.icon} size={26} stroke={1.95} /></span>
                          <span className="tt-bento-arrow" aria-hidden="true"><Icon name="chevron" size={15} stroke={2.2} /></span>
                        </div>
                        <span className="tt-bento-label">{tile.label}<small className="tt-bento-sub">TRENCH{tile.word}</small></span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="tt-profile-area" data-tour="profile" onPointerEnter={() => { prefetchPage("profile"); prefetchPage("profile-settings"); }}>
          <RailProfile
            uid={user?.uid}
            profile={profile}
            name={displayName}
            username={username}
            active={activePage === "profile"}
            onOpen={() => { navigate("profile"); setMobileSidebarOpen(false); }}
            onSettings={() => { navigate("profile-settings"); setMobileSidebarOpen(false); }}
          />
        </div>

        {/* Create sits under the profile card, always visible at the bottom of the rail. */}
        <div className="tt-create-wrap" ref={createMenuRef}>
          <button
            type="button"
            className="tt-post-button"
            title="Create"
            data-tour="create"
            onClick={() => setCreateMenuOpen((open) => !open)}
            aria-expanded={createMenuOpen}
            aria-haspopup="menu"
          >
            <Icon name="plus" size={20} stroke={2.4} />
            <span className="tt-post-button-label">Create</span>
          </button>

          <CreateMenu open={createMenuOpen} onClose={() => setCreateMenuOpen(false)} onPick={handleCreatePick} />
        </div>
      </aside>

      {mobileSidebarOpen && (
        <button
          type="button"
          className="tt-sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Phone account drawer (X-style). The desktop sidebar never shows on phones. */}
      <aside
        className={`tt-account-drawer ${mobileSidebarOpen ? "is-open" : ""}`}
        aria-label="Account"
        aria-hidden={!mobileSidebarOpen}
        onTouchStart={(event) => { drawerTouchRef.current = event.touches[0].clientX; }}
        onTouchEnd={(event) => {
          const start = drawerTouchRef.current;
          drawerTouchRef.current = null;
          if (start != null && start - event.changedTouches[0].clientX > 60) setMobileSidebarOpen(false);
        }}
      >
        <DrawerProfile
          uid={user?.uid}
          profile={profile}
          name={displayName}
          username={username}
          stats={ownStats}
          closeTabIndex={mobileSidebarOpen ? 0 : -1}
          onOpen={() => { setMobileSidebarOpen(false); navigate("profile"); }}
          onClose={() => setMobileSidebarOpen(false)}
        />
        <nav className="tt-account-drawer-nav">
          {[
            ["profile", "user", "My Profile"],
            ["profile-customisation", "sparkle", "Customise Profile"],
            ["profile-settings", "settings", "Settings"],
            ["wallet", "wallet", "Wallet"],
            ["tools", "tools", "Tools"],
            ["bookmarks", "bookmark", "Saved"],
            ...(PREMIUM_ENABLED ? [["premium", "spark", "Premium"]] : []), // TC-46 / TC-100
            ...(isStaff ? [["admin", "shield", "Admin"]] : []), // out29: admins only
          ].map(([id, icon, label]) => (
            <button key={id} type="button" className={activePage === id ? "active" : ""} data-tour={id === "profile-settings" ? "settings" : id} tabIndex={mobileSidebarOpen ? 0 : -1} onPointerEnter={() => prefetchPage(id)} onFocus={() => prefetchPage(id)} onClick={() => { setMobileSidebarOpen(false); navigate(id); }}>
              <Icon name={icon} size={22} /><span>{label}</span>
            </button>
          ))}
          {!isNativeApp() && (
            <button type="button" className="tt-drawer-getapp" tabIndex={mobileSidebarOpen ? 0 : -1} onClick={() => { setMobileSidebarOpen(false); window.location.assign("/download"); }}>
              <Icon name="down" size={22} /><span>Get the app</span>
            </button>
          )}
        </nav>
        <div className="tt-account-drawer-foot">
          <button type="button" tabIndex={mobileSidebarOpen ? 0 : -1} onClick={() => { setMobileSidebarOpen(false); openAccountManager("list"); }}>
            <Icon name="users" size={20} /><span>Switch account</span>
          </button>
          <button type="button" className="is-danger" tabIndex={mobileSidebarOpen ? 0 : -1} onClick={() => { setMobileSidebarOpen(false); handleLogout(); }}>
            <Icon name="logout" size={20} /><span>Log out</span>
          </button>
        </div>
        <LegalLinks onOpen={openLegal} />
      </aside>

      {/* MAIN CONTENT */}

      <main className="tt-main">
      <PostsProvider key={user?.uid || "signed-out"} user={user} profile={profile} onOpenPost={openPostDetail} onOpenProfile={openPublicProfile} onProfilePatch={patchOwnProfile}>

        {/* Phone top app bar */}
        <header className="tt-mobile-top-actions" aria-label="Mobile header">
          <button
            type="button"
            className="tt-mobile-avatar"
            onClick={() => setMobileSidebarOpen((open) => !open)}
            aria-label="Open account menu"
            aria-expanded={mobileSidebarOpen}
          >
            <Avatar letter={username[0]?.toUpperCase()} imageUrl={profile?.avatarUrl} decoration={profile?.decoration} />
          </button>
          <button type="button" className="tt-mobile-brand" onClick={() => navigate("home")} aria-label="TrenchTalk home">
            <span className="tt-brand-mark" aria-hidden="true" />
            <span className="tt-brand-name">TRENCH<span>TALK</span></span>
          </button>
          {/* TC-121: Yap launcher (phones) */}
          <span className="tt-mobile-top-right">
          <YapLauncher variant="mobile" onClick={() => setYapOpen(true)} />
          <button type="button" className="tt-mobile-icon-button" onClick={() => navigate("profile-settings")} aria-label="Settings">

            <Icon name="settings" size={21} />
          </button>
          </span>
        </header>

        <div className="tt-page">

          {/* MOBILE CREATE PAGE */}
          {activePage === "create" && (
            <section className="tt-standard-page tt-create-page">
              <div className="tt-page-heading">
                <div>
                  <span className="tt-eyebrow">SHARE WITH YOUR COMMUNITY</span>
                  <h1>Create a post</h1>
                  <p>What's happening? Start a conversation on TrenchTalk.</p>
                </div>
              </div>
              <PostComposer user={user} profile={profile} autoFocus rows={5} placeholder="What's happening?" className="tt-create-page-composer" onPosted={() => navigate("home")} />
            </section>
          )}

          {/* FEED */}

          {(activePage === "home" || activePage === "feed") && (
            <div className="tt-feed-layout">
              <section className="tt-feed">
                <div className="tt-feed-tabs" role="tablist" aria-label="Feed">
                  <button type="button" role="tab" aria-selected={feedTab === "for-you"} className={feedTab === "for-you" ? "selected" : ""} onClick={() => setFeedTab("for-you")}>For you</button>
                  <button type="button" role="tab" aria-selected={feedTab === "following"} className={feedTab === "following" ? "selected" : ""} onClick={() => setFeedTab("following")}>Following</button>
                  <CryptoFeedsButton uid={user?.uid} />
                </div>

                <button type="button" className="ttp-quick-compose" onClick={() => navigate("create")} aria-label="Write a post">
                  <Avatar letter={username[0]?.toUpperCase()} imageUrl={profile?.avatarUrl} decoration={profile?.decoration} />
                  <span className="ttp-quick-pill">What's happening?</span>
                  <span className="ttp-quick-icon" aria-hidden="true"><Icon name="image" size={20} /></span>
                </button>
                <PostComposer user={user} profile={profile} />

                <HomeFeed
                  user={user}
                  tab={feedTab}
                  emptyForYou={(
                  <EmptyState
                    icon={<Icon name="sparkle" size={30} />}
                    title="Nothing to see here yet."
                    description="This is where posts from your community will appear. Be the first to start the conversation."
                  >
                    <button type="button" className="tt-button-primary" onClick={() => openPost()}>Write the first post</button>
                    <button type="button" className="tt-button-ghost" onClick={() => { setExploreTab("people"); navigate("explore"); }}>Find people</button>
                  </EmptyState>
                  )}
                  emptyFollowing={(
                  <EmptyState
                    icon={<Icon name="users" size={30} />}
                    title="Your Following feed is empty."
                    description="Follow people and their posts will show up here, newest first."
                  >
                    <button type="button" className="tt-button-primary" onClick={() => { setExploreTab("people"); navigate("explore"); }}>Discover people</button>
                  </EmptyState>
                  )}
                />
              </section>

              {/* Right rail (wide screens only) */}
              <aside className="tt-feed-rail" aria-label="Highlights">
                <section className="tt-rail-card">
                  <header><h3>Trending coins</h3><button type="button" onClick={() => { setExploreTab("coins"); navigate("explore"); }}>See all</button></header>
                  {trendingTokens.length ? (
                    <ol className="tt-rail-list">
                      {trendingTokens.slice(0, 5).map((token, index) => {
                        const change = formatChange(token.market?.priceChange24h);
                        const up = Number(token.market?.priceChange24h) >= 0;
                        return (
                          <li key={token.mint || index}>
                            <button type="button" onClick={() => { setExploreTab("coins"); navigate("explore"); }}>
                              <span className="tt-rail-rank">{index + 1}</span>
                              <span className="tt-rail-copy"><strong>{token.name || "Unknown"}</strong><small>${token.symbol || "—"} · {formatMoney(token.market?.volume24h)} vol</small></span>
                              {change && <span className={`tt-rail-change ${up ? "positive" : "negative"}`}>{change}</span>}
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  ) : (
                    <p className="tt-rail-empty">Live market data is loading…</p>
                  )}
                  <NotAdvice variant="rail" onOpenRisk={() => openLegal("risk")} />
                </section>
                <GetAppCard />
                <LegalLinks onOpen={openLegal} />
              </aside>
            </div>
          )}

          {/* EXPLORE */}
          {activePage === "explore" && (
            <section className={`tt-standard-page tt-explore${exploreTab === "coins" ? " is-coins" : ""}`}>
              <div className="tt-page-heading">
                <div>
                  <span className="tt-eyebrow">DISCOVER TRENCHTALK</span>
                  <h1>Explore</h1>
                  <p>Find conversations, people, communities and coins.</p>
                </div>
              </div>

              <label className="tt-search tt-explore-search">
                <span>⌕</span>
                <input
                  type="search"
                  placeholder={
                    exploreTab === "trending" ? "Search posts and conversations..." :
                    exploreTab === "people" ? "Search people by name or username..." :
                    exploreTab === "communities" ? "Search communities..." :
                    "Search coins, tickers or paste a contract address..."
                  }
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>

              <div className="tt-market-tabs tt-explore-tabs" role="tablist" aria-label="Explore categories">
                {[["trending", "Trending"], ["people", "People"], ["communities", "Communities"], ["coins", "Coins"]].map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={exploreTab === id} className={exploreTab === id ? "selected" : ""} onClick={() => setExploreTab(id)}>
                    {label}{id === "coins" && <MentionDot match={n => n.surface === "coin"} className="is-inline" label="You were mentioned in a coin chat" />}
                  </button>
                ))}
              </div>

              {exploreTab === "coins" ? (
                <>
                  {user && !search.trim() && splitView && watchlist.premium && (
                    <Suspense fallback={<div className="ttpm-split-loading" aria-busy="true" />}>
                      <SplitView watchlist={watchlist.items} trending={trendingTokens} onOpen={setOpenCoin} />
                    </Suspense>
                  )}
                  {user && !search.trim() && <WatchlistStrip onOpen={setOpenCoin} />}
                  {!search.trim() && (
                    <div className="tt-coins-toolbar">
                      <div className="tt-coins-filter" role="tablist" aria-label="Coin list">
                        <button type="button" role="tab" aria-selected={coinsView === "trending"} className={coinsView === "trending" ? "is-on" : ""} onClick={() => setCoinsView("trending")}>Trending</button>
                        <button type="button" role="tab" aria-selected={coinsView === "trenchtalk"} className={coinsView === "trenchtalk" ? "is-on" : ""} onClick={() => setCoinsView("trenchtalk")}>TrenchTalk{ttLaunches.list.length ? <small>{ttLaunches.list.length}</small> : null}</button>
                      </div>
                      {user && !search.trim() && (
                        <div className="ttpm-split-toggle">
                          <button type="button" className={`ttpm-chip ${splitView && watchlist.premium ? "is-on" : ""}`} aria-pressed={Boolean(splitView && watchlist.premium)}
                            onClick={() => { if (!watchlist.premium) { window.dispatchEvent(new CustomEvent("tt:open-premium")); return; } setSplitView((v) => !v); }}>
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" /></svg>
                            Split view{!watchlist.premium && <span className="ttpm-lock is-small"><svg viewBox="0 0 24 24" width="9" height="9" aria-hidden="true"><path fill="currentColor" d="M12 1.6c.5 5.3 5.1 9.9 10.4 10.4-5.3.5-9.9 5.1-10.4 10.4C11.5 17.1 6.9 12.5 1.6 12 6.9 11.5 11.5 6.9 12 1.6Z" /></svg>Premium</span>}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {filteredTrendingTokens.length ? (
                    <div className="tt-token-grid" aria-busy={searchLoading || undefined}>
                      {filteredTrendingTokens.map((token, index) => <TokenCard key={`${token.chainId || token.source}:${token.mint}`} token={token} index={index} onImageError={handleTokenImageError} onOpen={setOpenCoin} wl={user ? watchlist : null} />)}
                    </div>
                  ) : searchLoading || (!search.trim() && coinsView !== "trenchtalk" && !trendingTokens.length) ? (
                    <div className="tt-token-grid" aria-busy="true" aria-label="Loading coins">
                      {Array.from({ length: 6 }, (_, i) => <TokenSkeleton key={i} />)}
                    </div>
                  ) : (
                    <EmptyState icon="⌕" title={search.trim() ? "No matching coins found." : coinsView === "trenchtalk" ? "No TrenchTalk launches yet." : "No trending coins available yet."} description={search.trim() ? (search.trim().length < 2 ? "Type at least 2 characters." : "Try another name, ticker or paste a contract address.") : coinsView === "trenchtalk" ? "Coins launched with Create a memecoin on TrenchTalk show up here straight away." : "Trending Solana tokens will appear here when market data is available."} />
                  )}
                  <div className="tt-coins-footer"><NotAdvice variant="rail" onOpenRisk={() => openLegal("risk")} /></div>
                  {openCoin && (
                    <Suspense fallback={null}>
                      <CoinDetail coin={openCoin} onClose={() => setOpenCoin(null)} />
                    </Suspense>
                  )}
                </>
              ) : (
                <>
                  <div className="tt-market-header">
                    <div>{exploreTab === "trending" ? "TRENDING CONVERSATIONS" : exploreTab === "people" ? "DISCOVER PEOPLE" : "DISCOVER COMMUNITIES"}</div>
                    <span>{exploreLoading ? "Loading..." : `${exploreResults.length} ${exploreTab === "trending" ? "posts" : exploreTab}`}</span>
                  </div>
                  {exploreLoading ? <div className="tt-search-status">Loading {exploreTab}...</div> : exploreError ? (
                    <EmptyState
                      icon="!"
                      title="Couldn't load this just now."
                      description="Give it another go in a moment."
                    >
                      <button type="button" className="tt-button-primary" onClick={() => {
                        const name = exploreTab === "trending" ? "posts" : exploreTab === "people" ? "publicProfiles" : "communities";
                        exploreCacheRef.current.delete(name);
                        setExploreError("");
                        setExploreReload((n) => n + 1);
                      }}>Try again</button>
                    </EmptyState>
                  ) : exploreResults.length === 0 ? (
                    <EmptyState
                      icon={exploreTab === "trending" ? "▤" : exploreTab === "people" ? "◎" : "◈"}
                      title={search.trim() ? `No matching ${exploreTab === "trending" ? "posts" : exploreTab} found.` : exploreTab === "trending" ? "No posts yet." : exploreTab === "people" ? "No people to discover yet." : "No communities yet."}
                      description={search.trim() ? "Try a different search." : exploreTab === "trending" ? "Be the first to post and start the conversation." : exploreTab === "people" ? "Public accounts will appear here. Use search to find someone." : "Communities you start or join will show up here."}
                    >
                      {!search.trim() && exploreTab === "trending" && (
                        <>
                          <button type="button" className="tt-button-primary" onClick={() => {
                            if (window.matchMedia("(max-width: 750px)").matches) navigate("create");
                            else openPost();
                          }}>Create a post</button>
                          <button type="button" className="tt-button-ghost" onClick={() => setExploreTab("people")}>Find people</button>
                        </>
                      )}
                    </EmptyState>
                  ) : exploreTab === "people" ? (
                    <div className="tt-discovery-grid">
                      {exploreResults.map((person) => <PersonCard key={person.id} person={person} onOpen={(item) => openPublicProfile(item)} />)}
                    </div>
                  ) : exploreTab === "communities" ? (
                    <div className="tt-discovery-grid is-communities">
                      {exploreResults.map((community) => <article className="tt-discovery-card tt-discovery-community is-clickable" key={community.id} role="button" tabIndex={0} onClick={() => openCommunity(community.id)} onKeyDown={(event) => { if (event.key === "Enter") openCommunity(community.id); }} style={{ backgroundImage: community.bannerUrl ? `url(${JSON.stringify(community.bannerUrl)})` : "linear-gradient(125deg, #1d3b26 0%, #2f5a3a 48%, #0f2417 100%)" }}>
                        {/* TC-97: full-banner community card, like the Featured community hero. */}
                        <span className="tt-discovery-community-scrim" aria-hidden="true" />
                        <CommunityIcon community={community} size={54} />
                        <div className="tt-discovery-copy"><strong>{community.name || community.title || community.slug || "Community"}</strong><span className="tt-discovery-community-meta"><em>{community.memberCount ?? community.membersCount ?? 0} members</em></span>{(community.description || community.bio) && <p>{community.description || community.bio}</p>}</div>
                        <span className="ttv2-featured-cta is-open tt-discovery-community-cta" aria-hidden="true">Open <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg></span>
                      </article>)}
                    </div>
                  ) : (
                    <div className="tt-discovery-posts ttp-explore-list">
                      {exploreResults.map((post) => <PostCard key={post.id} post={post} />)}
                    </div>
                  )}
                </>
              )}
            </section>
          )}


          {/* COMMUNITIES */}

          {activePage === "communities" && user && (
            <SocialErrorBoundary surface="Communities">
              <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading communities…</div>}>
                <CommunitiesPage user={user} profile={profile} communityId={activeCommunityId} onSelect={(id) => { setActiveCommunityId(id); if (typeof window !== "undefined") window.scrollTo({ top: 0 }); }} onOpenProfile={openPublicProfile} onOpenCoin={setOpenCoin} notifications={communityNotifications} onMessages={() => navigate("messages")} onOpenRoom={(p) => { setRoomPrefill(p || null); setOpenCreateRoom(true); navigate("rooms"); }} onOpenLive={(p) => { setLivePrefill(p || null); setOpenLiveStudio(true); navigate("live"); }} createRequested={openCreateCommunity} onCreateHandled={() => setOpenCreateCommunity(false)} />
              </Suspense>
            </SocialErrorBoundary>
          )}



          {/* MESSAGES */}
          {activePage === "messages" && (
            <SocialErrorBoundary surface="Messages">
              <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading messages…</div>}>
                <Messages user={user} profile={profile} contacts={messageContacts} preferences={appPreferences} onOpenProfile={openPublicProfile} onOpenCoin={setOpenCoin} onStartCall={startCall} onStartGroupCall={(p) => { setRoomPrefill(p || null); setOpenCreateRoom(true); navigate("rooms"); }} focusUid={dmFocus.uid} focusKey={dmFocus.key} />
              </Suspense>
            </SocialErrorBoundary>
          )}

          {/* LIVE STREAMS — stays mounted while active so PiP Mini-Player persists across tabs */}
          {(activePage === "live" || hasActiveStream) && user && (
            <SocialErrorBoundary surface="Live Streams" onReset={() => setHasActiveStream(false)}>
              <Suspense fallback={activePage === "live" ? <div className="tt-wallet-loading" aria-busy="true">Loading live streams…</div> : null}>
                <LiveStreamsPage
                  user={user}
                  profile={profile}
                  isVisible={activePage === "live"}
                  studioRequested={openLiveStudio}
                  studioPrefill={livePrefill}
                  onStudioHandled={() => { setOpenLiveStudio(false); setLivePrefill(null); }}
                  onOpenCoin={setOpenCoin}
                  onOpenProfile={openPublicProfile}
                  onActiveStreamChange={setHasActiveStream}
                  onExpandStream={() => navigate("live")}
                  initialStreamId={initialStreamId}
                  onInitialStreamHandled={() => setInitialStreamId("")}
                  hasActiveRoom={hasActiveRoom}
                  hasActiveCall={Boolean(incomingCall || outgoingCall)}
                />
              </Suspense>
            </SocialErrorBoundary>
          )}

          {/* VOICE & VIDEO ROOMS — stays mounted while active so Persistent Mini Audio Dock survives tab switches */}
          {(activePage === "rooms" || hasActiveRoom) && user && (
            <SocialErrorBoundary surface="Voice Rooms" onReset={() => setHasActiveRoom(false)}>
              <Suspense fallback={activePage === "rooms" ? <div className="tt-wallet-loading" aria-busy="true">Loading voice rooms…</div> : null}>
                <VoiceRoomsPage
                  user={user}
                  profile={profile}
                  isVisible={activePage === "rooms"}
                  createRequested={openCreateRoom}
                  createPrefill={roomPrefill}
                  initialRoomId={initialRoomId}
                  hasLivePip={hasActiveStream}
                  hasActiveCall={Boolean(incomingCall || outgoingCall)}
                  onInitialRoomHandled={() => setInitialRoomId("")}
                  onCreateHandled={() => { setOpenCreateRoom(false); setRoomPrefill(null); }}
                  onOpenCoin={setOpenCoin}
                  onActiveRoomChange={setHasActiveRoom}
                  onReturnToRooms={() => navigate("rooms")}
                />
              </Suspense>
            </SocialErrorBoundary>
          )}


          {/* NOTIFICATIONS */}

          {activePage === "notifications" && (

            <section className="tt-standard-page">

              <div className="tt-page-heading">

                <div>

                  <span className="tt-eyebrow">STAY UP TO DATE</span>

                  <h1>Notifications</h1>

                  <p>See what's happening around you.</p>
                  {typeof Notification !== "undefined" && Notification.permission === "denied" && (
                    <p className="tt-push-status" role="status">Notifications are blocked in your browser settings. Allow them for trenchtalk.live to receive alerts.</p>
                  )}

                </div>

              </div>



              {friendRequests.length + communityNotifications.length > 0 ? (
                <section className="tt-notification-list" aria-label="Notifications">
                  {friendRequests.map(request => (
                    <article className="tt-notification-card is-unread" key={request.uid}>
                      <UserAvatar uid={request.uid} fallback={{ displayName: request.fromName, username: request.fromUsername, avatarUrl: request.fromAvatarUrl }} size={46} onClick={() => openPublicProfile(request.uid)} />
                      <div className="tt-friend-request-copy">
                        <strong><UserName uid={request.uid} fallback={{ displayName: request.fromName, username: request.fromUsername }} onClick={() => openPublicProfile(request.uid)} /> sent you a friend request</strong>
                        <span>Friend request{timeAgo(request.createdAt) && ` · ${timeAgo(request.createdAt)}`}</span>
                      </div>
                      <div className="tt-notification-actions">
                        <button type="button" onClick={() => handleFriendRequestDecision(request, true)}>Accept</button>
                        <button type="button" className="decline" onClick={() => handleFriendRequestDecision(request, false)}>Decline</button>
                      </div>
                    </article>
                  ))}
                  <CommunityNotifications items={communityNotifications} onOpenCommunity={openCommunity} onOpenPost={openPostDetail} onOpenProfile={openPublicProfile} onDismiss={(id) => deleteNotification(user.uid, id).catch(() => {})} />
                </section>
              ) : (
                <EmptyState icon={<Icon name="bell" size={30} />} title="You're all caught up." description="Friend requests, likes and replies on your posts, and community activity will show up here." />
              )}

            </section>

          )}



          {/* TOOLS HUB */}
          {TOOLS_PAGES.includes(activePage) && (
            <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading tools…</div>}>
              <ToolsPage
                tool={activePage}
                onNavigate={navigate}
                onOpenPost={openPostDetail}
                onOpenProfile={openPublicProfile}
                onOpenCommunity={openCommunity}
              />
            </Suspense>
          )}

          {/* SAVED */}

          {activePage === "post" && activePost?.id && (
            <PostDetail key={activePost.id} postId={activePost.id} focusReply={activePost.reply} onBack={closePostDetail} />
          )}

          {activePage === "bookmarks" && (

            <section className="tt-standard-page">

              <div className="tt-page-heading">

                <div>

                  <span className="tt-eyebrow">KEEP WHAT MATTERS</span>

                  <h1>Saved posts</h1>

                  <p>Your bookmarked content.</p>

                </div>

              </div>



              <div className="ttp-profile-list">
                <SavedPosts empty={(
                  <EmptyState
                    icon={<Icon name="bookmark" size={30} />}
                    title="No saved posts yet."
                    description="Tap the bookmark on any post to keep it here for later."
                  />
                )} />
              </div>

            </section>

          )}



          {/* PROFILE */}

          {activePage === "profile" && (
            <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading profile…</div>}>
            <ProfilePage
              user={user}
              profile={profile}
              onNavigate={navigate}
              onOpenProfile={openPublicProfile}
              communitiesSlot={user ? <JoinedCommunities uid={user.uid} own onOpen={openCommunity} /> : null}
              postsSlot={user ? <ProfilePosts uid={user.uid} pinnedId={profile?.pinnedPostId || ""} /> : null}
              savedSlot={<SavedPosts empty={<EmptyState icon={<Icon name="bookmark" size={30} />} title="No saved posts yet." description="Tap the bookmark on any post to keep it here for later." />} />}
              repostsSlot={user ? <ProfileReposts uid={user.uid} /> : null}
              postsCount={ownPostCount}
              onLogout={handleLogout}
              savedAccounts={savedAccounts}
              onAddAccount={() => openAccountManager("add")}
              onSelectAccount={selectRememberedAccount}
              onFriendRequestDecision={handleFriendRequestDecision}
              friendRequests={friendRequests}
              relationshipStats={relationshipStats}
              friends={profileFriends}
            />
            </Suspense>
          )}

          {activePage === "public-profile" && viewingPublicProfile && (
            <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading profile…</div>}>
            <ProfilePage
              user={{ uid: viewingPublicProfile.uid || viewingPublicProfile.id, displayName: viewingPublicProfile.displayName, email: "" }}
              profile={viewingPublicProfile}
              viewOnly
              onOpenProfile={openPublicProfile}
              communitiesSlot={<JoinedCommunities key={viewingPublicProfile.uid || viewingPublicProfile.id} uid={viewingPublicProfile.uid || viewingPublicProfile.id} onOpen={openCommunity} />}
              postsSlot={<ProfilePosts key={`p-${viewingPublicProfile.uid || viewingPublicProfile.id}`} uid={viewingPublicProfile.uid || viewingPublicProfile.id} pinnedId={viewingPublicProfile.pinnedPostId || ""} />}
              repostsSlot={<ProfileReposts key={`r-${viewingPublicProfile.uid || viewingPublicProfile.id}`} uid={viewingPublicProfile.uid || viewingPublicProfile.id} />}
              postsCount={publicPostCount}
              backLabel={publicReturnRef.current === "explore" ? "Back to Explore" : "Back"}
              onNavigate={(page) => { setActivePage(page === "explore" || page === "profile" ? (publicReturnRef.current || "explore") : page); }}
              onLogout={handleLogout}
              currentUid={user?.uid}
              socialState={socialState}
              onFollow={(follow) => handleFollow(viewingPublicProfile, follow)}
              onFriendRequest={() => handleFriendRequest(viewingPublicProfile)}
              onReport={() => openReport({ targetType: "user", targetId: viewingPublicProfile.uid || viewingPublicProfile.id, targetUid: viewingPublicProfile.uid || viewingPublicProfile.id, label: `@${viewingPublicProfile.username || "member"}` })}
              onAdmin={isStaff ? () => openAdminFor(viewingPublicProfile.uid || viewingPublicProfile.id) : undefined}
              relationshipStats={relationshipStats}
              friends={profileFriends}
            />
            </Suspense>
          )}

          {activePage === "admin" && isStaff && (
            <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading admin…</div>}>
              <AdminPage user={user} focusUid={adminFocusUid} onFocusDone={() => setAdminFocusUid("")}
                onOpenProfile={openPublicProfile} onOpenPost={openPostDetail} onOpenCommunity={openCommunity} />
            </Suspense>
          )}

          {openCoin && !(activePage === "explore" && exploreTab === "coins") && (
            <Suspense fallback={null}>
              <CoinDetail coin={openCoin} onClose={() => setOpenCoin(null)} />
            </Suspense>
          )}

          {activePage === "premium" && PREMIUM_ENABLED && (
            <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading Premium…</div>}>
              <PremiumPage user={user} profile={profile} onClose={() => navigate(premiumBackRef.current && premiumBackRef.current !== "premium" ? premiumBackRef.current : "home")} focus={premiumFocus} onFocusDone={() => setPremiumFocus("")} onNavigate={navigate} onOpenCoins={() => { try { setSplitView(localStorage.getItem("tt-split-view") === "1"); } catch { /* ignore */ } setExploreTab("coins"); navigate("explore"); }} />
            </Suspense>
          )}

          {activePage === "wallet" && (
            <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading wallet…</div>}>
              <WalletPage user={user} profile={profile} onNavigate={navigate} />
            </Suspense>
          )}

          {activePage === "profile-settings" && (
            <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading settings…</div>}>
            <ProfileSettings
              page={activePage}
              user={user}
              profile={profile}
              onNavigate={navigate}
              onLogout={handleLogout}
              savedAccounts={savedAccounts}
              onAddAccount={() => openAccountManager("add")}
              onSelectAccount={selectRememberedAccount}
              onClose={() => navigate(returnPageRef.current || "home")}
              onReplayTutorial={() => setShowOnboarding(true)}
              onOpenLegal={openLegal}
            />
            </Suspense>
          )}

          {activePage === "legal" && (
            <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading…</div>}>
              <LegalPage docId={legalDoc} onDocChange={setLegalDoc} />
            </Suspense>
          )}

          {activePage === "profile-customisation" && (
            <Suspense fallback={<div className="tt-wallet-loading" aria-busy="true">Loading editor…</div>}>
            <ProfileEditor
              user={user}
              profile={profile}
              onProfileUpdated={setProfile}
              onNavigate={navigate}
              onLogout={handleLogout}
              savedAccounts={savedAccounts}
              onAddAccount={() => openAccountManager("add")}
              onSelectAccount={selectRememberedAccount}
            />
            </Suspense>
          )}



        </div>

      </PostsProvider>
      </main>

      {/* Phone floating compose button (X-style) */}
      {["home", "explore", "communities", "notifications", "profile", "bookmarks"].includes(activePage) && !(activePage === "communities" && activeCommunityId) && (
        <button type="button" className="tt-fab" data-tour="create" aria-label="Create" aria-haspopup="menu" onClick={() => { setMobileSidebarOpen(false); setFabMenuOpen(true); }}>
          <Icon name="plus" size={26} stroke={2.4} />
        </button>
      )}
      <CreateMenu open={fabMenuOpen} onClose={() => setFabMenuOpen(false)} onPick={handleCreatePick} />
      {memecoinOpen && <Suspense fallback={null}><CreateMemecoinModal onClose={() => setMemecoinOpen(false)} /></Suspense>}

      {/* Phone bottom tab bar — smoothly morphs into the Social Hub bar */}
      <nav className={`tt-tabbar ${mobileSocialOpen ? "is-social" : ""} ${mobileToolsOpen && !mobileSocialOpen ? "is-tools" : ""}`} aria-label={mobileSocialOpen ? "Social Hub" : mobileToolsOpen ? "Tools Hub" : "Primary"}>
        <div className="tt-tabbar-track tt-tabbar-track--main" aria-hidden={mobileSocialOpen || mobileToolsOpen}>
          {mobileTabs.map((item) => {
            const isSocialActive = item.id === "social" && (mobileSocialOpen || SOCIAL_HUB_PAGES.includes(activePage));
            const isToolsActive = item.id === "tools" && (mobileToolsOpen || TOOLS_PAGES.includes(activePage));
            return (
              <button
                key={item.id}
                type="button"
                tabIndex={mobileSocialOpen || mobileToolsOpen ? -1 : 0}
                className={`tt-tabbar-item ${item.id === "create" ? "is-create" : ""} ${activePage === item.id || isSocialActive || isToolsActive ? "active" : ""}`}
                data-tour={item.id}
                aria-current={activePage === item.id || isSocialActive || isToolsActive ? "page" : undefined}
                aria-expanded={item.id === "social" ? mobileSocialOpen : item.id === "tools" ? mobileToolsOpen : undefined}
                aria-label={item.label}
                onPointerEnter={() => item.id === "social" ? SOCIAL_HUB_PAGES.forEach(prefetchPage) : item.id === "tools" ? prefetchPage("tools-search") : prefetchPage(item.id)}
                onFocus={() => item.id === "social" ? SOCIAL_HUB_PAGES.forEach(prefetchPage) : item.id === "tools" ? prefetchPage("tools-search") : prefetchPage(item.id)}
                onClick={() => {
                  setMobileSidebarOpen(false);
                  if (item.id === "social") {
                    SOCIAL_HUB_PAGES.forEach(prefetchPage);
                    setMobileToolsOpen(false);
                    setMobileSocialOpen(true);
                  } else if (item.id === "tools") {
                    // TC-126: morph the bottom bar into Search / Scan / Track / Calc and open TRENCHSEARCH.
                    navigate("tools");
                  } else {
                    setMobileSocialOpen(false);
                    navigate(item.id);
                  }
                }}
              >
                <span className="tt-tabbar-icon">
                  <Icon name={item.icon} size={item.id === "create" ? 24 : 23} stroke={item.id === "create" ? 2.4 : 1.9} />
                  {item.id === "explore" && <MentionDot match={n => n.surface === "coin"} className="is-nav" />}
                  {item.id === "social" && !unreadMessageCount && <MentionDot match={n => n.surface === "dm" || n.surface === "community"} className="is-nav" />}
                  {item.id === "notifications" && friendRequests.length + unreadCommunityNotifications > 0 && <span className="tt-nav-badge">{friendRequests.length + unreadCommunityNotifications > 99 ? "99+" : friendRequests.length + unreadCommunityNotifications}</span>}
                  {item.id === "social" && unreadMessageCount > 0 && <span className="tt-nav-badge">{unreadMessageCount > 99 ? "99+" : unreadMessageCount}</span>}
                </span>
                {item.id !== "create" && <span className="tt-tabbar-label">{item.label}</span>}
              </button>
            );
          })}
        </div>

        <div className="tt-tabbar-track tt-tabbar-track--social" aria-hidden={!mobileSocialOpen}>
          <button
            type="button"
            tabIndex={mobileSocialOpen ? 0 : -1}
            className="tt-tabbar-item tt-tabbar-back"
            aria-label="Back to main navigation"
            onClick={() => setMobileSocialOpen(false)}
          >
            <span className="tt-tabbar-back-pill">
              <Icon name="back" size={19} stroke={2.4} />
            </span>
          </button>
          {SOCIAL_HUB_ITEMS.map((tile) => {
            const isActive = activePage === tile.id;
            const liveBadge = tile.id === "live" && socialCounts.liveCount > 0;
            const roomBadge = tile.id === "rooms" && socialCounts.roomCount > 0;
            const msgBadge = tile.id === "messages" && unreadMessageCount > 0;
            const isConnected =
              (tile.id === "live" && hasActiveStream) ||
              (tile.id === "rooms" && hasActiveRoom) ||
              (tile.id === "messages" && Boolean(incomingCall || outgoingCall));
            return (
              <button
                key={tile.id}
                type="button"
                tabIndex={mobileSocialOpen ? 0 : -1}
                className={`tt-tabbar-item is-social-slot ${isActive ? "active" : ""} ${isConnected ? "is-connected" : ""}`}
                aria-current={isActive ? "page" : undefined}
                aria-label={tile.label}
                onPointerEnter={() => prefetchPage(tile.id)}
                onClick={() => navigate(tile.id)}
              >
                <span className="tt-tabbar-icon">
                  <Icon name={tile.icon} size={22} stroke={1.95} />
                  {msgBadge && <span className="tt-nav-badge">{unreadMessageCount > 99 ? "99+" : unreadMessageCount}</span>}
                  {liveBadge && <span className="tt-nav-badge is-live-nav">{socialCounts.liveCount}</span>}
                  {roomBadge && <span className="tt-nav-badge is-room-nav">{socialCounts.roomCount}</span>}
                  {isConnected && <span className={`tt-tabbar-session-dot is-${tile.id}`} aria-hidden="true" />}
                </span>
                <span className="tt-tabbar-label">{tile.shortLabel || tile.label}</span>
              </button>
            );
          })}
        </div>
        <div className="tt-tabbar-track tt-tabbar-track--tools" aria-hidden={!mobileToolsOpen || mobileSocialOpen}>
          <button
            type="button"
            tabIndex={mobileToolsOpen && !mobileSocialOpen ? 0 : -1}
            className="tt-tabbar-item tt-tabbar-back"
            aria-label="Back to main navigation"
            onClick={() => { setMobileToolsOpen(false); if (TOOLS_PAGES.includes(activePage)) setActivePage("home"); }}
          >
            <span className="tt-tabbar-back-pill">
              <Icon name="back" size={19} stroke={2.4} />
            </span>
          </button>
          {[
            { id: "tools-search", icon: "search", label: "Search" },
            { id: "tools-scan", icon: "shield", label: "Scan" },
            { id: "tools-track", icon: "trending", label: "Track" },
            { id: "tools-calc", icon: "calc", label: "Calc" },
          ].map((tile) => (
            <button
              key={tile.id}
              type="button"
              tabIndex={mobileToolsOpen && !mobileSocialOpen ? 0 : -1}
              className={`tt-tabbar-item is-social-slot ${activePage === tile.id ? "active" : ""}`}
              aria-current={activePage === tile.id ? "page" : undefined}
              aria-label={`Trench${tile.label}`}
              onClick={() => navigate(tile.id)}
            >
              <span className="tt-tabbar-icon"><Icon name={tile.icon} size={22} stroke={1.95} /></span>
              <span className="tt-tabbar-label">{tile.label}</span>
            </button>
          ))}
        </div>
      </nav>


      {needsTerms && <Suspense fallback={null}><TermsGate updated={Boolean(profile?.acceptedTermsVersion)} onAccept={acceptTerms} onLogout={handleLogout} /></Suspense>}
      {showOnboarding && !needsTerms && (
        <Suspense fallback={null}>
        <Onboarding
          name={profile?.displayName || displayName}
          onFinish={completeOnboarding}
          onNavigate={(page) => { if (page === "explore") setExploreTab("people"); navigate(page); }}
          onOpenDrawer={() => setMobileSidebarOpen(true)}
          onCloseDrawer={() => setMobileSidebarOpen(false)}
        />
        </Suspense>
      )}

      {/* out16: notifications pop-up + live toasts (replaces the old tt-push-prompt) */}
      <ReportHost user={user} />
      {/* TC-121: Yap chat panel + Yap Auto-Mod popup */}
      <YapChat open={yapOpen} onClose={() => setYapOpen(false)} />
      <YapModNotice />
      {user && <AlertWatcher key={user.uid} />}
      {user && <NotificationCenter key={user.uid} user={user} ready={!needsTerms && !showOnboarding} drawerOpen={mobileSidebarOpen} activePage={activePage} onNavigate={navigate} onOpenCommunity={openCommunity} onOpenPost={openPostDetail} />}

      <SocialOfflineBar
        active={SOCIAL_HUB_PAGES.includes(activePage) || hasActiveStream || hasActiveRoom || Boolean(incomingCall || outgoingCall)}
      />

      {user && (incomingCall || outgoingCall) && (
        <SocialErrorBoundary
          surface="Call"
          compact
          onReset={() => {
            if (incomingCall?.id) dismissedCallIdRef.current = incomingCall.id;
            setIncomingCall(null);
            setOutgoingCall(null);
          }}
        >
          <Suspense fallback={null}>
            <CallOverlay
              key={outgoingCall ? `out-${outgoingCall.callee?.uid}-${outgoingCall.mode}` : `in-${incomingCall?.id}`}
              user={user}
              profile={profile}
              incomingCall={outgoingCall ? null : incomingCall}
              outgoingTarget={outgoingCall}
              onClearIncoming={() => {
                if (incomingCall?.id) dismissedCallIdRef.current = incomingCall.id;
                setIncomingCall(null);
              }}
              onCallClosed={() => {
                if (incomingCall?.id) dismissedCallIdRef.current = incomingCall.id;
                setIncomingCall(null);
                setOutgoingCall(null);
              }}
              onQuickChat={(peerUid) => {
                if (peerUid) setDmFocus({ uid: peerUid, key: Date.now() });
                navigate("messages");
              }}
            />
          </Suspense>
        </SocialErrorBoundary>
      )}

      {accountModalOpen && (
        <AccountSwitcher
          user={user}
          accounts={savedAccounts}
          startView={accountSheet.view}
          autoSwitchUid={accountSheet.autoUid}
          onClose={() => setAccountModalOpen(false)}
          onSwitched={handleAccountSwitched}
          onForget={forgetSavedAccount}
          onRemember={rememberAccount}
        />
      )}

    </div>

  );

}



export default App;
