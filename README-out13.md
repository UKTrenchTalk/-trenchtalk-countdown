# TrenchTalk: batch out13

**Contents:** legal and tutorial (rebased from out10), splash screen, owner permissions fix, login rebrand and lockout, Turnstile robot check, server cooldowns, and Discord-style chat channels.

Builds on **out12**. Copy each file to the same path in your repo; paths are relative to the repo root.
- **No new npm packages.**
- **No new Firestore indexes.** The chat reuses the existing `(channel ASC, createdAt DESC)` index.
- **One new `.env` line:** `VITE_TURNSTILE_SITE_KEY` (see `.env.example`). It's optional, and the app works without it.
- The Firebase keys and config (`src/firebase.js`) are untouched.

> **Legal templates, not legal advice.** The Terms, Privacy Policy, Risk Disclaimer, Community Guidelines and Cookie Notice (`src/legal/legalContent.js`, published at `/legal/`) are starting-point templates, **not legal advice**. Fill in `[LEGAL NAME]`, `[BUSINESS ADDRESS]` and `[CONTACT EMAIL]` in `src/legal/legalContent.js`, then run `node scripts/build-legal-pages.mjs`. Have a UK solicitor review them before launch, and bump `LEGAL_VERSION` after any material change so everyone re-accepts.

The terms state plainly that:
- nothing on TrenchTalk is financial advice;
- TrenchTalk takes no responsibility for trades or losses;
- the wallet is non-custodial (no keys or seed phrases are ever held);
- calls and CAs are not endorsed;
- scams and rug pulls are common;
- 18+ channels are self-declared;
- moderators and roles are run by community owners.

## Files
| Path | What changed |
|---|---|
| `src/main.jsx` | Mounts `<SplashHost/>` and `<HumanCheckHost/>` |
| `src/App.jsx` | Splash on open and after every login; tutorial, Terms gate and legal links (out10); follow and friend-request cooldown stamps, robot check on bursts |
| `src/App.css` | out10 legal/NFA bits plus small fixes |
| `src/pages/login.jsx` | **Rebrand**: neon lime on near-black, DM Sans, BETA TESTING tag and featured card restyled. **Lockout** with escalating waits, generic errors, rate-limited reset, Terms/Privacy links under the form. Sign-in, Google and username logic unchanged |
| `src/components/Splash.jsx` + `.css` | NEW: falling TRENCHTALK letters, minimum display time, reduced-motion aware |
| `src/components/Onboarding.jsx` + `.css` | Tutorial (out10) with the out13 neon animation: slide/fade steps, staggered entry, glowing progress bar, sweep, pulsing buttons, bottom sheet on phone, reduced motion |
| `src/components/HumanCheck.jsx` + `.css` | NEW: "Quick check, are you human?" Turnstile modal |
| `src/components/Messages.jsx` | DM sends batched with the `dm` cooldown stamp; robot check on spam and duplicates |
| `src/components/ProfileSettings.jsx`, `ProfilePage.jsx`, `ProfileEditor.jsx` | out10: Help & Legal, safe links, text clean-up |
| `src/wallet/WalletPage.jsx` | out10: `noopener noreferrer` links |
| `src/legal/*` | out10 legal pages, Terms gate, NFA notice (placeholders kept) |
| `src/security/guard.js` | out10: `cleanText`, `safeUrl`, rate limiters |
| `src/security/loginGuard.js` | NEW: login lockout (per email hash and per device) |
| `src/security/suspicion.js` | NEW: burst and duplicate detection → `guardHuman()` |
| `src/security/turnstile.js` | NEW: Turnstile loader and verification; switches itself off when there are no keys |
| `src/security/rateStamp.js` | NEW: adds the `users/{uid}/rate/{kind}` stamp to a batch |
| `src/communities/permissions.js` | Owner = `ownerUid`, `ownerId` or `createdBy` (legacy), or member role `owner`; the owner gets every permission |
| `src/communities/communityService.js` | Owner normalising, instant (optimistic) posts, reply snapshots, `cpost` stamp, live window for chat |
| `src/communities/communityUi.jsx` | `useDraft`: the unsaved bar resets after saving |
| `src/communities/CommunitySettings.jsx`, `ChannelSettings.jsx`, `CommunityForm.jsx` | Save-bar fixes, role assign/remove that updates instantly, `QuickRoleMenu` |
| `src/communities/CommunityView.jsx` | Text/announcement channels render as chat; role menu in the Members list; optimistic posts |
| `src/communities/ChatChannel.jsx` + `chat13.css` | NEW: Discord-style chat (see below) |
| `src/communities/communities12.css` | Role menu and pending-post styles |
| `functions/api/verify-turnstile.js` | NEW: **free Cloudflare Pages Function**; put it at the repo root next to `src/` |
| `public/_headers` | CSP: + Turnstile, + IPFS/Arweave metadata gateways |
| `public/legal/*.html`, `scripts/build-legal-pages.mjs` | Static legal pages (out10) |
| `firebase/firestore.rules` | **Full file.** Owner fixes, cooldown stamps, chat `replyTo` |
| `firebase/storage.rules` | **Full file.** Storage locked (the app uses Cloudinary) |
| `rules-tests/*` | Emulator tests (for reference; run from `rules-tests/`) |
| `SECURITY.md` | Plain-English security list and setup steps (also covers Turnstile) |
| `.env.example` | The one new variable |
| `shots/o13_*` | Screenshots, plus the splash clip (`o13_splash_*.gif` / `.mp4`) |

## Deploy order (important)
1. Add `VITE_TURNSTILE_SITE_KEY` (optional; see SECURITY.md §3) and deploy the **app first**, including the `functions/` folder.
2. **Then** publish `firebase/firestore.rules` (Firebase console → Firestore → Rules → paste → Publish) and `firebase/storage.rules`.
   - The new rules require the cooldown stamp, which only the new app writes.
   - Tabs still running the old app will get "permission denied" on follows, friend requests, DMs and community posts until they refresh.
3. Firebase console → Authentication → Settings → User actions → turn on **Email enumeration protection**.
   - Firebase already throttles repeated failed sign-ins (`auth/too-many-requests`), which backs up the app's lockout.

## Turnstile ("are you a robot?") setup, short version
The full click-by-click steps are in **SECURITY.md §3**.
1. Cloudflare dashboard → Turnstile → Add widget.
   - Hostnames: `trenchtalk.live`, `www.trenchtalk.live`, your `*.pages.dev` domain and `localhost`.
   - Mode: Managed.
2. Put the **site key** in `.env` as `VITE_TURNSTILE_SITE_KEY=…`. Add it as a Pages build variable too if Cloudflare builds your site.
3. Put the **secret key** in Pages → Settings → Variables and Secrets as the **Secret** `TURNSTILE_SECRET`, for Production and Preview. Never put it in `.env`.
4. Redeploy. `https://trenchtalk.live/api/verify-turnstile` should answer `method-not-allowed`, which means it's live.

This is free and needs no Blaze plan or Cloud Functions. With no keys set, the check is skipped and everything works as before.

## When the robot check appears
It only appears on suspicious behaviour:
- 12 follows a minute;
- 6 friend requests in 2 minutes;
- 8 community posts in 2 minutes;
- 25 DMs a minute;
- the same or nearly the same message 3 times in 10 minutes;
- a login lockout (5 wrong passwords per email or 10 per device; waits of 30 s, 2 min, then 10 min).

After passing, the user isn't asked again for 30 minutes.

## Chat channels (text and announcement)
- Fill the screen, with the oldest message at the top and the composer pinned to the bottom. The chat auto-scrolls to the newest message.
- A **"New messages ↓"** pill appears when you're scrolled up. Scrolling up loads older messages, 40 at a time, up to 400.
- Discord-style rows:
  - messages from the same person within 5 minutes are grouped;
  - timestamps show on hover;
  - date dividers.
- **Enter** sends, **Shift+Enter** adds a new line, **Esc** cancels a reply.
- Image attach, CA token card, slowmode countdown and instant (optimistic) send all work.
- A hover action bar offers 🔥 react, reply, thread and more (copy, copy CA, pin, delete, kick/ban for mods). Replies show a quote snippet; click it to jump to the original.
- Without Send Messages, the composer is replaced by "You do not have permission to send messages in this channel."
- **Phone:**
  - the composer sits above the keyboard (visualViewport);
  - the channel list is in the drawer;
  - tap a message to show its actions.
- Forum channels keep the card layout. Old posts display as normal; `replyTo` is an optional new field.

## Tests run (Mon 7 Dec 2026, 15:50–15:55 GMT)
- `npx vite build`: OK.
- Firestore emulator: **374/374 passed**.
  - `test12` + `test12_extra`: 213/213, the out11/out12 regression suite updated for the stamps.
  - `test13`: 33/33, including 17 cooldown tests: follow, friend request and DM with and without a stamp, inside and after the gap, backdated stamps, unknown kinds and other users' stamps.
  - `test13_backend`: 128/128, run against the real `communityService.js`/`permissions.js` as owner, admin, mod and member. It covers:
    - roles create/assign/remove;
    - channel/category CRUD and overrides;
    - @everyone;
    - settings;
    - posting, slowmode and the server cooldown;
    - pin, reply and like;
    - nickname, timeout, kick, ban/unban;
    - private join requests;
    - audit;
    - leave and delete;
    - legacy out11, `ownerId`-only and `createdBy`-only communities;
    - client-side owner detection;
    - chat `replyTo` valid/invalid;
    - the 40-message window.
- **CSP:** the built app (feed, community chat, login) and a live Turnstile widget were served with the `_headers` CSP. There were **0 violations** and no page errors.
- **Turnstile function** (with Cloudflare's test keys):
  - no secret → `unconfigured`;
  - missing token → 400;
  - pass key → success;
  - fail key → rejected;
  - wrong hostname → rejected;
  - GET → 405.
- **Splash:** plays on open and again after sign-in (checked with a delayed mock login).

If you use a Solana RPC host other than Helius or publicnode, add it to `connect-src` in `public/_headers`.
