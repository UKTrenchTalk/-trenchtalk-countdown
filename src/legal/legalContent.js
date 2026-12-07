// Single source of truth for TrenchTalk's legal pages.
// Used by the in-app reader (LegalPage.jsx) and by scripts/build-legal-pages.mjs,
// which writes the crawlable static copies to public/legal/*.html.
//
// BEFORE LAUNCH: replace every [PLACEHOLDER] and have a UK solicitor review.
// When you change the Terms or Privacy Policy in a material way, bump
// LEGAL_VERSION — every user will then be asked to accept again.
//
// Formatting: a block is either a paragraph string or an array of bullet strings.
// **double asterisks** make bold text. { note: "..." } renders a highlighted box.

export const LEGAL_VERSION = "2026-12-20";
export const LEGAL_EFFECTIVE_DATE = "20 December 2026";

export const LEGAL_ENTITY = {
  brand: "TrenchTalk",
  site: "trenchtalk.live",
  legalName: "[LEGAL NAME]",
  address: "[BUSINESS ADDRESS]",
  email: "[CONTACT EMAIL]",
  minimumAge: 18
};

const E = LEGAL_ENTITY;
const WHO = `TrenchTalk is operated by ${E.legalName}, a sole trader based in the United Kingdom trading as “TrenchTalk” (“TrenchTalk”, “we”, “us”, “our”). Our address is ${E.address} and you can contact us at ${E.email}.`;

export const NOT_ADVICE_SHORT = "Not financial advice. Coin data comes from third parties and may be wrong. Crypto is high risk — you could lose everything you put in. Do your own research.";

const terms = {
  id: "terms",
  title: "Terms of Service",
  short: "Terms",
  summary: "The agreement between you and TrenchTalk. Please read it — especially the sections on financial advice, your own responsibility for trading and our liability.",
  sections: [
    { heading: "1. Who we are and these Terms", blocks: [
      WHO,
      `These Terms of Service (“Terms”) govern your use of the TrenchTalk website at ${E.site}, our web app and any related services (together, the “Service”). By creating an account, ticking the box at sign-up or otherwise using the Service, you agree to these Terms, our Privacy Policy, our Risk Disclaimer and our Community Guidelines, which form part of these Terms. If you do not agree, do not use the Service.`
    ]},
    { heading: "2. The short version", blocks: [
      { note: "**Nothing on TrenchTalk is financial, investment, tax or legal advice.** You alone are responsible for your trading decisions and any losses. TrenchTalk never holds your funds or private keys. Coin data comes from third parties and may be wrong. Calls, contract addresses and promotions posted by users, community owners or moderators are their own opinions — we do not check or endorse them. TrenchTalk accepts no liability for trades, losses, scams, rug pulls or any third-party token, link or wallet, to the fullest extent the law allows. **We will never ask for your seed phrase.**" },
      "This summary is for convenience only. The full Terms below apply."
    ]},
    { heading: "3. Eligibility", blocks: [
      `You must be at least ${E.minimumAge} years old and able to enter into a legally binding contract to use the Service. By using it you confirm that you are. If we learn that someone under ${E.minimumAge} has an account, we will close it.`,
      "You must not use the Service if you are barred from doing so under the laws of the United Kingdom or the country where you live, or if we have previously suspended or removed your account."
    ]},
    { heading: "4. What TrenchTalk is — and what it is not", blocks: [
      "TrenchTalk is a social platform where people talk about memecoins, crypto and online communities. It lets you create a profile, post, follow people, add friends, send messages and view market information supplied by third parties.",
      "TrenchTalk is **not** an exchange, broker, dealer, investment adviser, financial adviser, portfolio manager, wallet provider, custodian or bank. We are not authorised or regulated by the Financial Conduct Authority (FCA). We do not buy, sell, arrange, execute or settle trades for anyone, and we do not issue, sponsor or endorse any token."
    ]},
    { heading: "5. No financial advice", blocks: [
      { note: "**Nothing on TrenchTalk is financial, investment, tax, legal or any other kind of professional advice, and nothing is a recommendation, solicitation or offer to buy, sell or hold any cryptoasset or other investment.**" },
      "Posts, messages, comments, profiles, coin pages, trending lists, prices, charts, rankings and any other content on the Service — whether written by other users, by us or generated automatically — are provided for general information and discussion only. They are opinions, not advice. A coin appearing on TrenchTalk, trending or being discussed is not an endorsement.",
      "Before making any financial decision you should do your own research and, where appropriate, get advice from an independent adviser authorised by the FCA."
    ]},
    { heading: "6. You are solely responsible for your trading decisions", blocks: [
      "Every decision you make to buy, sell, hold, swap, send or otherwise deal in any cryptoasset is made by you alone, at your own risk. **You are solely responsible for your own trading decisions and for any losses you suffer**, including losing all of the money you put in.",
      "To the fullest extent permitted by law, TrenchTalk accepts **no responsibility or liability** for:",
      [
        "any trade, investment or transaction you make or fail to make, or its outcome;",
        "any loss of money, cryptoassets, profit or opportunity;",
        "scams, rug pulls, honeypots, pump-and-dump schemes, liquidity pulls, exploits, hacks or fraud carried out by anyone;",
        "any third-party token, smart contract, project, website, link, airdrop, exchange, decentralised application or wallet, including ones mentioned, linked or shared on TrenchTalk;",
        "anything another user says, posts, promises or sends you."
      ],
      "Please read our Risk Disclaimer, which explains the main risks of cryptoassets."
    ]},
    { heading: "7. TrenchTalk is non-custodial", blocks: [
      "TrenchTalk **never holds, controls or has access to your funds, cryptoassets, private keys or seed (recovery) phrases.** Any wallet features connect to a wallet you control (for example Phantom, Solflare or Backpack). Every transaction is reviewed and signed by you inside your own wallet, and is sent directly to the blockchain.",
      "Blockchain transactions are irreversible. We cannot cancel, reverse, refund or recover any transaction, lost funds or lost keys.",
      { note: "**We will never ask for your seed phrase or private key.** Anyone who does — including someone claiming to be TrenchTalk staff — is trying to steal from you." }
    ]},
    { heading: "8. Market and coin data", blocks: [
      "Prices, market caps, volumes, liquidity, charts, token names, logos and other coin information on the Service come from third parties (such as GeckoTerminal, CoinGecko, Jupiter and Solana network providers) and from public blockchain data. We do not create, check or guarantee it.",
      "This data is provided **“as is”**. It may be delayed, incomplete, inaccurate, manipulated or unavailable, and token names and logos can be copied by scammers. Always verify contract addresses and information yourself before acting on it."
    ]},
    { heading: "9. Calls, contract addresses and promotions are not endorsed", blocks: [
      "Users, community owners and moderators can post “calls”, price targets, charts, contract addresses (CAs), token cards, links, giveaways and promotions. **These are the personal opinions of the person who posted them. TrenchTalk does not check, verify, audit, approve or endorse any call, CA, token, project, link or promotion**, even when it appears in a community, is pinned, is posted by a moderator or owner, is shown with a price card, or is trending.",
      "A token card, logo, “verified” mark from a data provider, holder role or high member count does not mean a token is safe, legitimate or a good investment. Token names and logos can be copied by scammers. **Always check the contract address yourself before you buy anything.**",
      "Anyone may be paid, rewarded or hold a large position in a coin they talk about. Treat every call as possibly biased, and never buy something just because someone on TrenchTalk said to."
    ]},
    { heading: "10. Scam warning", blocks: [
      { note: "**Crypto attracts scammers. TrenchTalk staff, community owners and moderators will never ask you for your seed phrase, private key, password, sign-in code or funds, and will never ask you to “verify”, “validate” or “sync” your wallet.** Anyone who does is trying to steal from you." },
      [
        "Be suspicious of DMs offering giveaways, airdrops, “support”, guaranteed returns, presales or “send X, get 2X back”.",
        "Never connect your wallet to, or sign a transaction on, a site you don’t fully trust. Read what your wallet asks you to approve.",
        "People can impersonate others with copied names, avatars and roles. Check the @username.",
        "If you are scammed, report it to your bank or wallet provider, to Action Fraud (actionfraud.police.uk) and to us. Blockchain transactions cannot be reversed, and we cannot recover lost funds."
      ]
    ]},
    { heading: "11. Your account", blocks: [
      "You must give accurate information when you sign up and keep your login details secure. You are responsible for everything that happens under your account(s), including any additional accounts you add on your device. Tell us straight away at " + E.email + " if you think your account has been accessed without permission.",
      "Usernames must not impersonate another person, brand or TrenchTalk, and we may reclaim or change usernames that do."
    ]},
    { heading: "12. Your content", blocks: [
      "You keep ownership of the content you post, upload or send on TrenchTalk (“your content”). Your content is your own responsibility, and it reflects your views — not ours.",
      "So that we can run the Service, you give us a worldwide, non-exclusive, royalty-free, transferable licence (with the right to sub-license to our service providers) to host, store, copy, display, adapt (for example to fit different screens) and distribute your content for the purpose of operating, securing, improving and promoting the Service. This licence ends when your content is deleted from the Service, except for copies kept in backups for a limited time or where we must keep it by law.",
      "You promise that you have the rights needed to share your content and that it does not break the law or these Terms. We do not endorse user content and we do not check it before it is published."
    ]},
    { heading: "13. Rules of conduct", blocks: [
      "You must follow our Community Guidelines. In particular, you must not use the Service to:",
      [
        "scam, defraud, phish or mislead anyone, or share wallet drainers, malicious contracts or malware;",
        "coordinate pump-and-dump schemes or otherwise manipulate any market;",
        "promote a token you are paid or rewarded to promote without clearly disclosing that;",
        "present yourself as a financial adviser or give personalised investment advice;",
        "impersonate any person, project, brand or TrenchTalk;",
        "post anything illegal, hateful, harassing, threatening, sexually explicit or that infringes someone else’s rights;",
        "spam, scrape, overload, probe or attack the Service, or bypass any security or rate limits."
      ]
    ]},
    { heading: "14. Communities, owners, roles and moderators", blocks: [
      "Any user can create a community. The person who creates it is its **owner**. Owners can create channels and categories, set channel permissions, slowmode and content settings, and create **roles** (for example Moderator, OG or Holder) that give members extra permissions, such as managing messages, timing out, kicking or banning members, or viewing the audit log.",
      "**Community owners, moderators and anyone with a role are users, not TrenchTalk staff.** They do not act for us or speak for us, and a role, colour, badge or holder status is not an endorsement by TrenchTalk of that person or anything they post. Owners and moderators are responsible for how they run their communities and must follow these Terms and our Community Guidelines when they moderate.",
      "Community-level moderation (for example removing posts, timeouts, kicks and bans) is decided by the community’s owner and moderators. We do not review those decisions, but we may step in, remove content or communities, or take action against an owner or moderator who abuses their powers or breaks these Terms. Community owners can see an audit log of moderation actions taken by their staff.",
      "Holder roles are based on a read-only check of a public wallet balance. They can be wrong or out of date and are not proof that anyone is trustworthy."
    ]},
    { heading: "15. Age-restricted (18+) channels", blocks: [
      `TrenchTalk is for adults only (${E.minimumAge}+). In addition, community owners can mark a channel as **age-restricted (18+)** for mature conversation. Before entering one, you must confirm that you are ${E.minimumAge} or over; if your profile shows you are under ${E.minimumAge} you will be blocked. We do not carry out ID checks, so by confirming you are telling us the truth.`,
      "Age-restricted channels must still follow these Terms and our Community Guidelines. They are **not** a place for illegal content, sexual content involving anyone under 18, non-consensual content, or anything else our Guidelines prohibit, and we will remove it and may report it to the authorities. Owners who mark a channel 18+ are responsible for keeping it within the rules."
    ]},
    { heading: "16. Moderation, suspension and termination", blocks: [
      "We may, at our discretion and without notice, **remove or restrict any content, and suspend, limit or permanently close any account**, if we reasonably believe it breaks these Terms or the law, creates risk or harm for others or for TrenchTalk, or if we are required to do so. Where reasonable and lawful we will tell you why.",
      "You can stop using the Service at any time and can ask us to delete your account by emailing " + E.email + ". Sections 5–10 and 18–23 continue to apply after your account ends."
    ]},
    { heading: "17. Third-party services and links", blocks: [
      "The Service relies on and links to services run by others, including wallets, blockchains, data providers and websites shared by users. We do not control them and are not responsible for their content, availability, security or practices. Your use of them is at your own risk and under their own terms. External links open in a new tab and are shared by users — check them carefully."
    ]},
    { heading: "18. Availability and changes to the Service", blocks: [
      "We are a small, independent service that is still growing. We will try to keep TrenchTalk running smoothly, but we do not promise that it will always be available, uninterrupted, secure or error-free. We may change, suspend or stop any part of the Service at any time."
    ]},
    { heading: "19. Disclaimer", blocks: [
      "To the fullest extent permitted by law, the Service and all content and data on it are provided **“as is” and “as available”**, without any warranties, conditions or representations of any kind, whether express or implied, including as to accuracy, reliability, fitness for a particular purpose or non-infringement. Nothing in this section affects your statutory rights as a consumer."
    ]},
    { heading: "20. Limitation of liability", blocks: [
      "**Nothing in these Terms excludes or limits our liability for death or personal injury caused by our negligence, for fraud or fraudulent misrepresentation, or for any other liability that cannot be excluded or limited under the laws of England and Wales.** Nothing affects your statutory rights as a consumer.",
      "Subject to that, and to the fullest extent permitted by law:",
      [
        "we are not liable for any loss of money, cryptoassets, profits, revenue, investments, trading opportunities, data or goodwill, or for any trading or investment losses of any kind;",
        "we are not liable for losses caused by third-party tokens, smart contracts, wallets, links, websites, data providers or blockchains, by other users or their content, or by scams, rug pulls, hacks or fraud carried out by others;",
        "we are not liable for any indirect or consequential loss, or for any loss that was not reasonably foreseeable;",
        "the Service is provided for domestic and private use, and we have no liability to you for any business loss;",
        "our total liability to you for all claims relating to the Service is limited to £100 or the total amount you paid us in the 12 months before the claim, whichever is greater."
      ]
    ]},
    { heading: "21. Indemnity", blocks: [
      "To the extent permitted by law, you agree to indemnify TrenchTalk and its operator against any claims, losses, liabilities, damages, costs and expenses (including reasonable legal fees) brought by a third party arising from your content, your use of the Service, your breach of these Terms or your breach of any law or of anyone else’s rights."
    ]},
    { heading: "22. Changes to these Terms", blocks: [
      "We may update these Terms from time to time, for example to reflect changes to the Service or the law. The version and effective date are shown at the top of this page. If we make a material change we will tell you in the app or by email and may ask you to accept the new Terms before you continue. If you do not agree to the updated Terms you must stop using the Service."
    ]},
    { heading: "23. Governing law and general terms", blocks: [
      "These Terms, and any dispute or claim arising out of or in connection with them or the Service (including non-contractual disputes), are governed by the **laws of England and Wales**, and the courts of England and Wales have jurisdiction. If you live in Scotland or Northern Ireland as a consumer, you may also bring proceedings in your local courts.",
      "If any part of these Terms is found to be unenforceable, the rest stays in force. If we do not enforce a right straight away, we can still enforce it later. You may not transfer your rights under these Terms; we may transfer ours to someone who takes over the Service. No one other than you and us has any right to enforce these Terms under the Contracts (Rights of Third Parties) Act 1999. These Terms, together with the documents they refer to, are the entire agreement between you and us about the Service.",
      "Questions? Contact us at " + E.email + "."
    ]}
  ]
};

const privacy = {
  id: "privacy",
  title: "Privacy Policy",
  short: "Privacy",
  summary: "What personal data TrenchTalk collects, why, who processes it and your rights under UK GDPR and the Data Protection Act 2018.",
  sections: [
    { heading: "1. Who is responsible for your data", blocks: [
      WHO,
      "We are the “controller” of your personal data for the purposes of the UK General Data Protection Regulation (UK GDPR) and the Data Protection Act 2018. For any privacy question or request, email " + E.email + "."
    ]},
    { heading: "2. The data we collect", blocks: [
      "**Account data:** your email address, username, a sign-in identifier, and — if you sign in with Google — the name and profile photo link Google shares with us. Passwords are handled by Firebase Authentication; we never see or store them.",
      "**Legal acceptance:** the version of the Terms you accepted and when.",
      "**Profile data:** display name, bio, avatar and banner images, profile colours and styles, badge text, and any website, X or Telegram links you choose to add.",
      "**Social data:** who you follow, who follows you, friend requests and friends.",
      "**Messages:** direct messages you send and receive with friends, files and images you attach, reactions, read receipts, typing indicators and message-preview information for your inbox.",
      "**Posts and communities:** posts, replies, likes and images you share, communities you create or join, the roles, nickname and holder status you have in each community, timeouts, bans and moderation actions involving you (including community audit-log entries), and your per-community notification settings.",
      "**Age confirmation:** if you open an age-restricted channel, a yes/no flag that you confirmed you are 18 or over and when. If your profile includes a date of birth, it is used to check your age. We do not collect ID documents.",
      "**Settings:** your app preferences (for example theme, accessibility, privacy, notification and language settings) and whether you have completed the welcome tutorial.",
      "**Device and technical data:** if you turn on notifications, a push-notification token, your device platform and browser user-agent. Our hosting and infrastructure providers also process IP addresses and request logs to deliver and secure the Service.",
      "**Data stored only on your device:** see our Cookie Notice (for example, keeping you signed in, remembered accounts on that device and display preferences).",
      "**Wallet:** if you connect a wallet, your public wallet address is read in your browser to show balances and build transactions. We do not store it on our servers.",
      { note: "**We never collect your private keys or seed phrases**, and we do not collect payment card details. We do not sell your personal data and we do not use it for advertising." }
    ]},
    { heading: "3. How we use your data and our lawful bases", blocks: [
      [
        "**To provide the Service** (creating your account, showing your profile, delivering messages, saving your settings) — necessary to perform our contract with you.",
        "**To keep TrenchTalk safe** (preventing spam, fraud, scams and abuse, enforcing our Terms, securing accounts) — our legitimate interests in running a safe platform, and to comply with legal obligations.",
        "**To send push notifications** — your consent, which you give in your browser and can withdraw at any time in your browser or app settings.",
        "**To record that you accepted our Terms** — our legitimate interests and to establish, exercise or defend legal claims.",
        "**To respond to you** and to legal requests — our legitimate interests and legal obligations."
      ],
      "We do not make decisions about you based solely on automated processing that have legal or similarly significant effects."
    ]},
    { heading: "4. Who we share data with (processors)", blocks: [
      "We use trusted service providers who process data on our behalf under contracts that require them to protect it:",
      [
        "**Google Firebase** (Google LLC / Google Ireland Ltd) — Firebase Authentication, Cloud Firestore database and Firebase Cloud Messaging. Google acts as our data processor under the Firebase Data Processing and Security Terms.",
        "**Cloudflare, Inc.** — website hosting, content delivery, security and the server function that sends push notifications.",
        "**Cloudinary Ltd** — storage and delivery of images and files you upload to messages or your profile.",
        "**Google Fonts** — delivers the fonts used by the site; Google receives your IP address when fonts load."
      ],
      "**Market-data and blockchain providers.** To show coin information and wallet balances, your browser connects directly to third-party services such as GeckoTerminal, CoinGecko, Jupiter, Helius and PublicNode (Solana RPC). They receive your IP address and the request (for example a token or public wallet address) and act under their own privacy policies.",
      "**Other users** can see your public profile, followers, following and friends, and the people you message can see your messages.",
      "We may also disclose data if required by law, to protect people from harm or fraud, or to a successor if the Service is transferred."
    ]},
    { heading: "5. International transfers", blocks: [
      "Some of our providers store or access data outside the UK, including in the United States and the EEA. Where this happens we rely on UK adequacy regulations (including the UK Extension to the EU–US Data Privacy Framework where the provider is certified) or the UK International Data Transfer Agreement / Addendum to the EU Standard Contractual Clauses."
    ]},
    { heading: "6. How long we keep data", blocks: [
      [
        "Account, profile, social and settings data — while your account is open, and deleted within 30 days of account closure (backups may take up to a further 90 days).",
        "Messages — while your account is open; messages you sent may remain visible to the recipient.",
        "Records of Terms acceptance and moderation actions — up to 6 years after account closure, to deal with legal claims.",
        "Push tokens — until you turn notifications off or the token expires."
      ]
    ]},
    { heading: "7. Security", blocks: [
      "We use access-controlled database rules, encrypted connections (HTTPS), security headers and reputable infrastructure providers. No online service can be completely secure, so please use a strong, unique password and never share your seed phrase with anyone."
    ]},
    { heading: "8. Your rights", blocks: [
      "Under UK data protection law you have the right to: access your data; have inaccurate data corrected; have your data erased; restrict or object to our use of it; data portability; and withdraw consent at any time (without affecting earlier processing). To use these rights, email " + E.email + ". We will reply within one month.",
      "You also have the right to complain to the Information Commissioner’s Office (ICO) — ico.org.uk, telephone 0303 123 1113. We would appreciate the chance to resolve your concern first."
    ]},
    { heading: "9. Age", blocks: [
      `TrenchTalk is only for people aged ${E.minimumAge} or over. We do not knowingly collect data from anyone younger, and we will delete any account we find belongs to someone under ${E.minimumAge}.`
    ]},
    { heading: "10. Changes", blocks: [
      "We may update this policy. The version and effective date are shown at the top. We will tell you about material changes in the app or by email."
    ]}
  ]
};

const risk = {
  id: "risk",
  title: "Risk Disclaimer",
  short: "Risk",
  summary: "Cryptoassets — memecoins especially — are extremely risky. Read this before acting on anything you see on TrenchTalk.",
  sections: [
    { heading: "Don’t invest unless you’re prepared to lose all the money you invest", blocks: [
      { note: "**This is a high-risk area and you are unlikely to be protected if something goes wrong.** Cryptoassets are largely unregulated in the UK. You will not have access to the Financial Ombudsman Service or the Financial Services Compensation Scheme (FSCS) if something goes wrong." },
      "**Nothing on TrenchTalk is financial, investment or tax advice.** TrenchTalk does not research, vet, audit, verify or endorse any token, project, person or link. You are solely responsible for your own decisions and any losses."
    ]},
    { heading: "Key risks", blocks: [
      [
        "**Total loss.** Memecoins and new tokens can fall to zero within minutes. Most do.",
        "**Extreme volatility.** Prices can swing wildly and liquidity can vanish, so you may be unable to sell.",
        "**Scams and rug pulls.** Developers or insiders can drain liquidity, mint new supply, block selling (“honeypots”), or dump bundled holdings.",
        "**Impersonation and fake tokens.** Scammers copy names, tickers, logos and accounts. Always check the contract address from an official source.",
        "**Wallet drainers and phishing.** Malicious links, fake airdrops and signature requests can empty your wallet. Never sign anything you don’t understand. Never share your seed phrase.",
        "**Smart-contract and network risk.** Bugs, exploits, network outages, congestion and failed transactions can cause losses.",
        "**Irreversible transactions.** Blockchain transactions cannot be reversed. Sending to the wrong address means the funds are gone.",
        "**Shilling and paid promotion.** People discussing a coin may own it, be paid to promote it, or plan to sell to you. Treat all opinions with suspicion.",
        "**Data may be wrong.** Prices, market caps, volumes and charts come from third parties, may be delayed or manipulated, and are provided as-is.",
        "**Regulation and tax.** Laws can change. You are responsible for any tax due (for example Capital Gains Tax to HMRC) and for complying with the law where you live."
      ]
    ]},
    { heading: "Protect yourself", blocks: [
      [
        "Only use money you can afford to lose completely.",
        "Do your own research and verify contract addresses yourself.",
        "Treat calls, CAs and “alpha” in communities as unverified opinions, even from owners, moderators or people with roles. Posters may be paid or holding.",
        "Use a separate wallet for high-risk trading and keep long-term holdings elsewhere.",
        "Be very wary of anyone who DMs you about a coin, an airdrop or “support”.",
        "Consider speaking to an FCA-authorised financial adviser. You can check firms on the FCA Register and read the FCA’s guidance on cryptoassets at fca.org.uk."
      ]
    ]},
    { heading: "No liability", blocks: [
      "To the fullest extent permitted by law, TrenchTalk accepts no liability for any trades, losses, scams, rug pulls, or any third-party tokens, links, websites or wallets. See sections 6 and 16 of our Terms of Service."
    ]}
  ]
};

const guidelines = {
  id: "guidelines",
  title: "Community Guidelines",
  short: "Guidelines",
  summary: "How to keep the trenches fun, honest and safe for everyone.",
  sections: [
    { heading: "The basics", blocks: [
      "TrenchTalk is for real conversation about memecoins, crypto and online culture. Banter is welcome; harm is not. These guidelines form part of our Terms of Service."
    ]},
    { heading: "Not allowed", blocks: [
      [
        "**Scams and fraud** — rug promotions, fake giveaways or airdrops, phishing links, wallet drainers, malicious contracts, “send me X and I’ll send back 2X”.",
        "**Market manipulation** — coordinating pump-and-dumps, wash-trading groups, or knowingly spreading false information to move a price.",
        "**Undisclosed promotion** — if you are paid, rewarded or hold a large position in a coin you are shilling, say so clearly (e.g. “#ad” or “I hold this”).",
        "**Pretending to give financial advice** — do not present yourself as a financial adviser or promise returns.",
        "**Asking for or sharing seed phrases or private keys** — ever, for any reason.",
        "**Impersonation** — of other users, projects, influencers, brands or TrenchTalk staff.",
        "**Harassment, hate and threats** — targeting people based on who they are, bullying, doxxing or sharing someone’s private information.",
        "**Illegal or harmful content** — including child sexual abuse material (reported to authorities), terrorism, sexual content without consent, self-harm encouragement, and content that infringes copyright.",
        "**Spam and abuse of the platform** — mass-messaging, bot accounts, scraping, evading bans or rate limits, or attacking the Service."
      ]
    ]},
    { heading: "Communities, roles and moderators", blocks: [
      [
        "**Owners and moderators are members, not TrenchTalk staff.** A role or colour doesn’t mean we endorse someone or their calls.",
        "If you run a community, moderate fairly and within these Guidelines. Don’t use roles, bans or timeouts to harass people, run scams or hide warnings about a scam.",
        "Don’t create roles, names or icons that pretend to be TrenchTalk staff or official partners.",
        "Respect channel settings: slowmode, read-only announcement channels and private channels exist for a reason. Don’t try to get around a timeout or ban with another account.",
        "Pinning or posting a call as a moderator doesn’t make it advice. Label paid promotions clearly."
      ]
    ]},
    { heading: "Age-restricted (18+) channels", blocks: [
      [
        "Only enter 18+ channels if you are 18 or over. Lying about your age breaks our Terms.",
        "18+ means mature conversation and banter, **not** a rules-free zone: everything in “Not allowed” still applies, and there is zero tolerance for sexual content involving minors.",
        "Owners: only mark a channel 18+ if it needs it, and keep it within the rules."
      ]
    ]},
    { heading: "Stay safe", blocks: [
      [
        "TrenchTalk staff, community owners and moderators will never DM you asking for keys, seed phrases, passwords, sign-in codes or funds, or ask you to “verify” your wallet.",
        "Calls and CAs are opinions, not endorsements. Check the contract address yourself and assume anyone shilling might be paid or holding.",
        "Check links before clicking — external links open in a new tab and are posted by users, not by TrenchTalk.",
        "Nothing here is financial advice. Do your own research."
      ]
    ]},
    { heading: "Reporting and enforcement", blocks: [
      "Report content or accounts to " + E.email + " (in-app reporting is coming). We may remove content, restrict features, suspend or permanently ban accounts, and report illegal activity to the authorities. Serious violations can lead to an immediate ban without warning. If you think we made a mistake, email us and we will review it."
    ]}
  ]
};

const cookies = {
  id: "cookies",
  title: "Cookie Notice",
  short: "Cookies",
  summary: "TrenchTalk does not use advertising or analytics cookies. We only store what is strictly necessary to run the app.",
  sections: [
    { heading: "What we use", blocks: [
      "We do not use advertising, tracking or analytics cookies. We use your browser’s storage (cookies, local storage, session storage and IndexedDB) only for things that are strictly necessary for the Service you ask for, so under the Privacy and Electronic Communications Regulations (PECR) we do not need your consent for them:",
      [
        "**Sign-in session** (Firebase Authentication, stored in IndexedDB) — keeps you logged in securely.",
        "**Remembered accounts** (tt-saved-accounts) — lets you switch between accounts on this device. No passwords are stored.",
        "**Preferences** (tt-profile-settings-v1, theme and appearance keys) — remembers your theme and settings.",
        "**Tutorial and Terms** (tt-onboarding-*, tt-terms-*) — remembers that you have finished the tutorial and accepted the Terms.",
        "**Notifications** — remembers your push-notification token if you turn notifications on.",
        "**Wallet** (tt-wallet-name) — remembers which wallet app you last connected. No keys are stored.",
        "**Security cookies** set by Cloudflare (e.g. __cf_bm) — protect the site from bots and attacks."
      ]
    ]},
    { heading: "Third parties", blocks: [
      "Fonts are loaded from Google Fonts and coin data from third-party providers; these requests share your IP address but we do not let them set tracking cookies through TrenchTalk. See our Privacy Policy for details."
    ]},
    { heading: "Your choices", blocks: [
      "You can clear or block storage in your browser settings, but you will be signed out and some features will stop working. If we ever add non-essential cookies (for example analytics), we will ask for your consent first."
    ]}
  ]
};

export const LEGAL_DOCS = [terms, privacy, risk, guidelines, cookies];
export const LEGAL_DOC_IDS = LEGAL_DOCS.map(item => item.id);
export const legalPath = (id) => `/legal/${id}.html`;
