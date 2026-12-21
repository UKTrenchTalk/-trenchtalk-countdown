import { useEffect, useMemo, useState } from "react";
import { BANNER_GRADIENTS, bannerGradientCss } from "../profiles/bannerGradients.js";
import "../profiles/profile21.css";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase";
import { uploadProfileImage } from "../Services/cloudinaryService";
import { cleanLine, cleanText, safeUrl } from "../security/guard.js";
import Icon from "./Icon.jsx";
import { useLiveProfile } from "../profiles/liveProfiles.jsx";
import { PREMIUM_ENABLED, hasPremiumAccess, isPremiumCosmetic, PREMIUM_NEW, openPremium } from "../premium/premium.js"; // TC-46
import PremiumLock from "../premium/PremiumLock.jsx";
import {
  AVATAR_DECORATIONS, PROFILE_EFFECTS, NAME_STYLES, CARD_STYLES, THEME_PRESETS,
  presetFields, DecoratedAvatar, ProfileEffect, decorationId, effectId, nameStyleId
} from "./profileCosmetics.jsx";

const DEFAULT_ACCENT = "#b9d85a";

const DEFAULTS = {
  displayName: "",
  username: "",
  bio: "",
  accentColor: DEFAULT_ACCENT,
  avatarUrl: "",
  bannerUrl: "",
  profileTheme: "minimal",
  cardColor: "#e4eadc",
  borderColor: "#bac8ae",
  nameColor: "#263827",
  nameSize: "large",
  fontFamily: "space",
  avatarShape: "circle",
  avatarSize: "large",
  avatarBorderColor: "#e4eadc",
  bannerHeight: 220,
  bannerPosition: "center",
  bannerGradient: "none",
  profileLayout: "standard",
  decoration: "none",
  profileEffect: "none",
  nameStyle: "none",
  badgeText: "",
  website: "",
  twitter: "",
  telegram: ""
};

const COLOR_FIELDS = [
  ["accentColor", "Accent colour"],
  ["cardColor", "Profile card colour"],
  ["borderColor", "Card border colour"],
  ["nameColor", "Display name colour"],
  ["avatarBorderColor", "Avatar border colour"]
];

export default function ProfileEditor({
  user,
  profile,
  onProfileUpdated,
  onNavigate,
  onLogout,
  savedAccounts = [],
  onSelectAccount,
  onAddAccount
}) {
  const [form, setForm] = useState(DEFAULTS);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState("");
  const [message, setMessage] = useState("");
  const [cosmeticTab, setCosmeticTab] = useState("decoration");
  const premium = hasPremiumAccess(useLiveProfile(user?.uid)); // TC-46
  const lockedPicks = premium ? [] : [
    ["decoration", form.decoration], ["profileEffect", form.profileEffect], ["nameStyle", form.nameStyle], ["bannerGradient", form.bannerGradient],
  ].filter(([kind, id]) => isPremiumCosmetic(kind, id));
  const lockTag = (kind, id) => (isPremiumCosmetic(kind, id) ? <PremiumLock small isNew={PREMIUM_NEW.has(id)} unlocked={premium} /> : null);

  useEffect(() => {
    setForm({
      ...DEFAULTS,
      ...(profile || {}),
      displayName:
        profile?.displayName || user?.displayName || "",
      username:
        profile?.username || user?.email?.split("@")[0] || ""
    });
  }, [profile, user]);

  const updateField = (field, value) => {
    setForm(current => ({
      ...current,
      [field]: value
    }));
  };

  const previewStyle = useMemo(() => ({
    "--profile-accent": form.accentColor,
    "--profile-card": form.cardColor,
    "--profile-border": form.borderColor,
    "--profile-name": form.nameColor,
    "--profile-avatar-border": form.avatarBorderColor
  }), [form]);

  async function handleImageUpload(event, type) {
    const file = event.target.files?.[0];

    if (!file) return;

    if (file.size > 8 * 1024 * 1024) {
      setMessage("Images must be smaller than 8 MB.");
      event.target.value = "";
      return;
    }

    setMessage("");
    setUploading(type);

    try {
      const result = await uploadProfileImage(file, type);

      updateField(
        type === "avatar" ? "avatarUrl" : "bannerUrl",
        result.url
      );

      setMessage(
        `${type === "avatar" ? "Avatar" : "Banner"} uploaded. Save to publish it.`
      );
    } catch (error) {
      console.error("Profile image upload failed:", error);
      setMessage(error.message || "Image upload failed.");
    } finally {
      setUploading("");
      event.target.value = "";
    }
  }

  async function handleSave(event) {
    event.preventDefault();

    if (!user?.uid) {
      setMessage("You must be signed in to save your profile.");
      return;
    }

    const displayName = form.displayName.trim();
    const username = form.username.trim().toLowerCase();
    const bio = form.bio.trim();

    if (!displayName) {
      setMessage("Please enter a display name.");
      return;
    }

    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
      setMessage("Your existing username is invalid.");
      return;
    }

    if (bio.length > 160) {
      setMessage("Your bio cannot exceed 160 characters.");
      return;
    }

    const badLink = [["twitter", "X / Twitter"]]
      .find(([key]) => String(form[key] || "").trim() && !safeUrl(form[key]));
    if (badLink) {
      setMessage(`${badLink[1]} must be a normal web link starting with https://`);
      return;
    }

    if (lockedPicks.length) {
      setMessage("PREMIUM: Some looks you picked are TrenchTalk Premium. Get Premium to save them, or pick a free one.");
      return;
    }

    setSaving(true);
    setMessage("");

    try {
      const updatedProfile = {
        ...form,
        displayName: cleanLine(displayName, 40),
        username,
        bio: cleanText(bio, 160),
        badgeText: cleanLine(form.badgeText, 28),
        website: safeUrl(form.website),
        twitter: safeUrl(form.twitter),
        telegram: safeUrl(form.telegram),
        avatarUrl: safeUrl(form.avatarUrl),
        bannerUrl: safeUrl(form.bannerUrl),
        bannerHeight: Math.min(
          360,
          Math.max(100, Number(form.bannerHeight) || 220)
        ),
        updatedAt: serverTimestamp()
      };

      // TC-46: Premium status, pins and the featured coin are written by their own flows (and checked by
      // the rules), so a stale copy in this form must never be written back.
      for (const key of ["premiumUntil", "premiumLifetime", "premiumSource", "premiumCodeUsed", "premiumSince", "premiumBy", "featuredCoin", "pinnedPostId", "verified", "verifiedBy", "verifiedAt", "lastActive"]) delete updatedProfile[key];

      await setDoc(
        doc(db, "users", user.uid),
        updatedProfile,
        { merge: true }
      );

      // Keep the public directory copy in sync. Never publish private user fields.
      const publicFields = [
        "displayName", "username", "bio", "avatarUrl", "bannerUrl",
        "accentColor", "cardColor", "borderColor", "nameColor", "nameSize",
        "fontFamily", "avatarShape", "avatarSize", "avatarBorderColor",
        "bannerHeight", "bannerPosition", "profileTheme", "profileLayout",
        "decoration", "badgeText", "website", "twitter", "telegram",
        "profileEffect", "nameStyle", "bannerGradient"
      ];
      const publicProfile = Object.fromEntries(
        publicFields
          .filter((field) => updatedProfile[field] !== undefined)
          .map((field) => [field, updatedProfile[field]])
      );
      try {
        await setDoc(
          doc(db, "publicProfiles", user.uid),
          { uid: user.uid, ...publicProfile, updatedAt: serverTimestamp() },
          { merge: true }
        );
      } catch (publicError) {
        // If the security rules don't allow the newer cosmetic fields yet,
        // still publish everything else so saving never breaks.
        if (publicError?.code !== "permission-denied") throw publicError;
        const { profileEffect, nameStyle, bannerGradient, pinnedPostId, ...legacyPublic } = publicProfile; // eslint-disable-line no-unused-vars
        await setDoc(
          doc(db, "publicProfiles", user.uid),
          { uid: user.uid, ...legacyPublic, updatedAt: serverTimestamp() },
          { merge: true }
        );
        console.warn("Public profile saved without profileEffect/nameStyle — update Firestore rules to allow them.", profileEffect, nameStyle);
      }

      // Update the main React profile state immediately.
      onProfileUpdated?.({
        ...(profile || {}),
        ...updatedProfile,
        updatedAt: new Date().toISOString()
      });

      setMessage("Your profile has been saved successfully.");
    } catch (error) {
      console.error("Profile save failed:", error);

      setMessage(
        error.code
          ? `Save failed (${error.code}): ${error.message}`
          : error.message || "Could not save your profile."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ttpe-layout">

      <aside className="ttpe-sidebar">
        <div className="ttpe-sidebar-heading">
          USER SETTINGS
        </div>

        <button
          type="button"
          className="ttpe-nav-item"
          onClick={() => onNavigate?.("profile")}
        >
          <span className="ttpe-nav-icon"><Icon name="user" size={18} /></span>
          My Profile
        </button>

        <button
          type="button"
          className="ttpe-nav-item active"
          onClick={() => onNavigate?.("profile-customisation")}
        >
          <span className="ttpe-nav-icon"><Icon name="sparkle" size={18} /></span>
          Profile Customisation
        </button>
        <button type="button" className="ttpe-nav-item" onClick={() => onNavigate?.("profile-settings")}>
          <span className="ttpe-nav-icon"><Icon name="settings" size={18} /></span>
          Settings
        </button>

        <div className="ttpe-sidebar-divider" />

        <div className="ttpe-sidebar-account">
          <div className="ttpe-sidebar-avatar">
            {form.avatarUrl ? (
              <img src={form.avatarUrl} alt="" />
            ) : (
              form.displayName?.[0]?.toUpperCase() || "T"
            )}
          </div>

          <div className="ttpe-sidebar-account-info">
            <strong>{form.displayName || "Your account"}</strong>
            <span>@{form.username || "username"}</span>
          </div>
        </div>

        <div className="ttpe-saved-accounts">
          {Array.from(new Map(savedAccounts.filter(item => item?.uid && item.uid !== user?.uid).map(item => [item.uid, item])).values()).map(item => (
            <button type="button" key={item.uid} className={`ttpe-saved-account ${item.uid === user?.uid ? "is-active" : ""}`} onClick={() => onSelectAccount?.(item)}>
              <span className="ttpe-saved-account-avatar">{item.avatarUrl ? <img src={item.avatarUrl} alt="" /> : (item.displayName || item.email || "T")[0].toUpperCase()}</span>
              <span className="ttpe-saved-account-copy"><strong>{item.displayName || item.email}</strong><small>@{item.username || item.email?.split("@")[0] || "member"}</small></span>
              {item.uid !== user?.uid && <span className="ttpe-saved-account-remove" onClick={(event) => { event.stopPropagation(); window.dispatchEvent(new CustomEvent("tt-remove-saved-account", { detail: item.uid })); }}>×</span>}
            </button>
          ))}
        </div>
        <div className="ttpe-sidebar-actions">
          <button
            type="button"
            className="ttpe-add-account"
            onClick={() => onAddAccount?.()}
          >
            <span><Icon name="plus" size={16} /></span>
            <span className="ttpe-add-account-label">
              Add another account
            </span>
          </button>

          <button
            type="button"
            className="ttpe-logout-button"
            onClick={onLogout}
          >
            Log out
          </button>
        </div>
      </aside>

      <main className="ttpe-main">

        <header className="ttpe-header">
          <div>
            <span className="ttpe-eyebrow">YOUR IDENTITY</span>
            <h1>Profile Customisation</h1>
            <p>
              Make your TrenchTalk profile your own.
            </p>
          </div>
        </header>

        <section className="ttpe-section">

          <div className="ttpe-section-heading">
            <div>
              <h2>Live profile preview</h2>
              <p>
                Your changes appear here before you publish them.
              </p>
            </div>
          </div>

          <div
            className={`ttpe-preview-card theme-${form.profileTheme} layout-${form.profileLayout} decoration-${form.decoration}`}
            style={previewStyle}
          >
            <ProfileEffect id={form.profileEffect} />
            <div
              className="ttpe-banner"
              style={{
                backgroundColor: form.accentColor,
                backgroundImage: form.bannerUrl
                  ? `url(${form.bannerUrl})`
                  : bannerGradientCss(form.bannerGradient) || "none",
                backgroundPosition: form.bannerPosition,
                height: `${form.bannerHeight}px`
              }}
            >
              <label className="ttpe-banner-button">
                {uploading === "banner"
                  ? "Uploading..."
                  : "Upload banner"}

                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={e => handleImageUpload(e, "banner")}
                  disabled={Boolean(uploading)}
                />
              </label>
            </div>

            <div className="ttpe-preview-content">

              <div
                className={`ttpe-avatar-container avatar-${form.avatarSize}`}
              >
                <DecoratedAvatar decoration={form.decoration}>
                <div
                  className={`ttpe-avatar shape-${form.avatarShape}`}
                >
                  {form.avatarUrl ? (
                    <img src={form.avatarUrl} alt="Profile avatar" />
                  ) : (
                    <span>
                      {form.displayName?.[0]?.toUpperCase() || "T"}
                    </span>
                  )}
                </div>
                </DecoratedAvatar>
                <label className="ttpe-avatar-button">
                  {uploading === "avatar"
                    ? "Uploading..."
                    : "Upload avatar"}

                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={e => handleImageUpload(e, "avatar")}
                    disabled={Boolean(uploading)}
                  />
                </label>
              </div>

              <div
                className={`ttpe-preview-identity name-${form.nameSize} font-${form.fontFamily} name-fx-${nameStyleId(form.nameStyle)}`}
              >
                <h2>{form.displayName || "Your name"}</h2>
                <span>@{form.username || "username"}</span>
                <p>{form.bio || "Your bio will appear here."}</p>
              </div>


            </div>
          </div>
        </section>

        <form
          className="ttpe-form-card ttpe-advanced-form"
          onSubmit={handleSave}
        >

          {/* IDENTITY */}

          <section className="ttpe-settings-group">

            <div className="ttpe-section-heading has-icon">
              <span className="ttpe-section-icon"><Icon name="user" size={18} /></span>
              <div>
                <h2>Identity</h2>
                <p>Your public name and account details.</p>
              </div>
            </div>

            <div className="ttpe-field">
              <label htmlFor="ttpe-display-name">
                DISPLAY NAME
              </label>

              <input
                id="ttpe-display-name"
                value={form.displayName}
                onChange={e =>
                  updateField("displayName", e.target.value)
                }
                maxLength={40}
                placeholder="Your display name"
              />
            </div>

            <div className="ttpe-field">
              <label>USERNAME</label>

              <div className="ttpe-username-input">
                <span>@</span>
                <input
                  value={form.username}
                  readOnly
                />
              </div>

              <small>
                Usernames are managed separately and cannot currently
                be changed here.
              </small>
            </div>

            <div className="ttpe-field">
              <div className="ttpe-label-row">
                <label htmlFor="ttpe-bio">ABOUT ME</label>
                <span>{form.bio.length}/160</span>
              </div>

              <textarea
                id="ttpe-bio"
                value={form.bio}
                onChange={e => updateField("bio", e.target.value)}
                maxLength={160}
                rows={3}
                placeholder="Tell people a little about yourself..."
              />
            </div>

          </section>

          {/* PROFILE ARTWORK */}

          <section className="ttpe-settings-group ttpe-artwork-group">

            <div className="ttpe-section-heading has-icon">
              <span className="ttpe-section-icon"><Icon name="sparkle" size={18} /></span>
              <div>
                <h2>Profile artwork</h2>
                <p>Tune your banner framing, gradient backdrop and avatar silhouette.</p>
              </div>
            </div>

            <div className="ttpe-artwork-controls">
              <div className="ttpe-artwork-card">
                <div className="ttpe-artwork-card-head">
                  <label>BANNER POSITION</label>
                  <span className="ttpe-artwork-val">{form.bannerPosition || "center"}</span>
                </div>
                <div className="ttpe-seg-row" role="radiogroup" aria-label="Banner position">
                  {[
                    ["top", "Top"],
                    ["center", "Center"],
                    ["bottom", "Bottom"],
                    ["left", "Left"],
                    ["right", "Right"],
                  ].map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      role="radio"
                      aria-checked={(form.bannerPosition || "center") === val}
                      className={(form.bannerPosition || "center") === val ? "selected" : ""}
                      onClick={() => updateField("bannerPosition", val)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ttpe-artwork-card">
                <div className="ttpe-artwork-card-head">
                  <label htmlFor="ttpe-banner-h">BANNER HEIGHT</label>
                  <span className="ttpe-artwork-val">{form.bannerHeight}px</span>
                </div>
                <input
                  id="ttpe-banner-h"
                  className="ttpe-range"
                  type="range"
                  min="100"
                  max="360"
                  step="10"
                  value={form.bannerHeight}
                  onChange={e => updateField("bannerHeight", e.target.value)}
                />
                <div className="ttpe-range-ticks"><span>Compact</span><span>Standard</span><span>Tall</span></div>
              </div>

              <div className="ttpe-artwork-card is-wide">
                <div className="ttpe-artwork-card-head">
                  <label>AVATAR SHAPE</label>
                  <span className="ttpe-artwork-val">{form.avatarShape || "circle"}</span>
                </div>
                <div className="ttpe-shape-row" role="radiogroup" aria-label="Avatar shape">
                  {[
                    ["circle", "Circle"],
                    ["rounded", "Rounded"],
                    ["square", "Square"],
                  ].map(([value, label]) => (
                    <button
                      type="button"
                      key={value}
                      role="radio"
                      aria-checked={(form.avatarShape || "circle") === value}
                      className={(form.avatarShape || "circle") === value ? "selected" : ""}
                      onClick={() => updateField("avatarShape", value)}
                    >
                      <span className={"ttpe-shape-glyph is-" + value} aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="ttpe-field ttpe-gradient-field">
              <div className="ttpe-artwork-card-head">
                <label>BANNER GRADIENT</label>
                {form.bannerUrl && (
                  <button type="button" className="ttpe-link-button" onClick={() => updateField("bannerUrl", "")}>
                    Remove image to use gradient
                  </button>
                )}
              </div>
              <div className="ttpe-gradient-row" role="radiogroup" aria-label="Banner gradient">
                {BANNER_GRADIENTS.map(([id, title, css]) => {
                  const active = (form.bannerGradient || "none") === id;
                  const locked = isPremiumCosmetic("bannerGradient", id);
                  const isNew = PREMIUM_NEW.has(id);
                  return (
                    <button
                      type="button"
                      key={id}
                      role="radio"
                      aria-checked={active}
                      title={title}
                      className={"ttpe-gradient" + (active ? " selected" : "") + (id === "none" ? " is-none" : "")}
                      style={{ background: css || "repeating-linear-gradient(45deg, var(--tt-surface-2) 0 6px, var(--tt-surface) 6px 12px)" }}
                      onClick={() => updateField("bannerGradient", id)}
                    >
                      {locked && PREMIUM_ENABLED && (
                        <span className={"ttpe-grad-badge" + (premium ? " is-unlocked" : "")}>
                          {isNew ? "NEW" : "PRO"}
                        </span>
                      )}
                      <span className="ttpe-grad-label">{title}</span>
                    </button>
                  );
                })}
              </div>
              {!form.bannerUrl && <p className="ttpe-cosmetics-hint">Shown as your banner backdrop. Upload an image above to override.</p>}
            </div>

          </section>

          <section className="ttpe-settings-group ttpe-cosmetics">
            <div className="ttpe-section-heading has-icon">
              <span className="ttpe-section-icon"><Icon name="sparkle" size={18} /></span>
              <div>
                <h2>Cosmetics</h2>
                <p>Decorations, effects and themes. Changes show in the preview straight away.</p>
              </div>
            </div>
            <div className="ttpe-cosmetics-tabs" role="tablist" aria-label="Cosmetic categories">
              {[["decoration", "Avatar decoration"], ["effect", "Profile effect"], ["name", "Name style"], ["theme", "Profile theme"]].map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={cosmeticTab === id} className={cosmeticTab === id ? "selected" : ""} onClick={() => setCosmeticTab(id)}>{label}</button>
              ))}
            </div>

            {cosmeticTab === "decoration" && (
              <div className="ttpe-cosmetic-grid" style={previewStyle}>
                {AVATAR_DECORATIONS.map(([id, label]) => {
                  const selected = decorationId(form.decoration) === id;
                  return (
                    <button key={id} type="button" className={`ttpe-cosmetic ${selected ? "selected" : ""}`} aria-pressed={selected} onClick={() => updateField("decoration", id)}>
                      {id === "none" ? <span className="ttpe-cosmetic-none"><Icon name="close" size={18} /></span> : (
                        <DecoratedAvatar decoration={id}>
                          <span className="ttpe-cosmetic-avatar">{form.avatarUrl ? <img src={form.avatarUrl} alt="" /> : (form.displayName?.[0]?.toUpperCase() || "T")}</span>
                        </DecoratedAvatar>
                      )}
                      <strong>{label}</strong>
                      {lockTag("decoration", id)}
                      {selected && <span className="ttpe-cosmetic-check"><Icon name="check" size={13} stroke={3} /></span>}
                    </button>
                  );
                })}
              </div>
            )}

            {cosmeticTab === "effect" && (
              <div className="ttpe-cosmetic-grid" style={previewStyle}>
                {PROFILE_EFFECTS.map(([id, label]) => {
                  const selected = effectId(form.profileEffect) === id;
                  return (
                    <button key={id} type="button" className={`ttpe-cosmetic ${selected ? "selected" : ""}`} aria-pressed={selected} onClick={() => updateField("profileEffect", id)}>
                      <span className="ttpe-cosmetic-card is-dark">{id === "none" ? null : <ProfileEffect id={id} />}</span>
                      <strong>{label}</strong>
                      {lockTag("profileEffect", id)}
                      {selected && <span className="ttpe-cosmetic-check"><Icon name="check" size={13} stroke={3} /></span>}
                    </button>
                  );
                })}
              </div>
            )}

            {cosmeticTab === "name" && (
              <div className="ttpe-cosmetic-grid" style={previewStyle}>
                {NAME_STYLES.map(([id, label]) => {
                  const selected = nameStyleId(form.nameStyle) === id;
                  return (
                    <button key={id} type="button" className={`ttpe-cosmetic ${selected ? "selected" : ""}`} aria-pressed={selected} onClick={() => updateField("nameStyle", id)}>
                      <span className={`ttpe-cosmetic-name font-${form.fontFamily} name-fx-${id}`}><h2>{form.displayName || "Your name"}</h2></span>
                      <strong>{label}</strong>
                      {lockTag("nameStyle", id)}
                      {selected && <span className="ttpe-cosmetic-check"><Icon name="check" size={13} stroke={3} /></span>}
                    </button>
                  );
                })}
              </div>
            )}

            {cosmeticTab === "theme" && (
              <>
                <div className="ttpe-field">
                  <label>CARD STYLE</label>
                  <div className="ttpe-choice-row">
                    {CARD_STYLES.map(([value, title]) => (
                      <button type="button" key={value} className={form.profileTheme === value ? "selected" : ""} onClick={() => updateField("profileTheme", value)}>{title}</button>
                    ))}
                  </div>
                </div>
                <p className="ttpe-cosmetics-hint">Presets set your card, accent and name colours together. Fine-tune them below under Appearance.</p>
                <div className="ttpe-cosmetic-grid">
                  {THEME_PRESETS.map((preset) => {
                    const [id, label, card, accent, name] = preset;
                    const selected = form.cardColor?.toLowerCase() === card && form.accentColor?.toLowerCase() === accent;
                    return (
                      <button key={id} type="button" className={`ttpe-cosmetic ${selected ? "selected" : ""}`} aria-pressed={selected} onClick={() => { if (!premium && isPremiumCosmetic("themePreset", id)) { setMessage("PREMIUM: The " + label + " theme is part of TrenchTalk Premium."); return; } setForm(current => ({ ...current, ...presetFields(preset) })); }}>
                        <span className="ttpe-cosmetic-theme" style={{ background: `linear-gradient(165deg, ${card} 25%, color-mix(in srgb, ${accent} 42%, ${card}) 100%)` }}>
                          <i style={{ background: accent }} /><b style={{ background: name }} />
                        </span>
                        <strong>{label}</strong>
                        {lockTag("themePreset", id)}
                        {selected && <span className="ttpe-cosmetic-check"><Icon name="check" size={13} stroke={3} /></span>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* APPEARANCE */}

          <section className="ttpe-settings-group">

            <div className="ttpe-section-heading has-icon">
              <span className="ttpe-section-icon"><Icon name="settings" size={18} /></span>
              <div>
                <h2>Appearance</h2>
                <p>Fine-tune your profile's visual identity.</p>
              </div>
            </div>

            {COLOR_FIELDS.map(([field, label]) => (
              <div className="ttpe-field" key={field}>
                <label htmlFor={`ttpe-${field}`}>
                  {label.toUpperCase()}
                </label>

                <div className="ttpe-colour-picker">
                  <input
                    id={`ttpe-${field}`}
                    type="color"
                    value={form[field]}
                    onChange={e =>
                      updateField(field, e.target.value)
                    }
                  />

                  <strong>{form[field].toUpperCase()}</strong>
                </div>
              </div>
            ))}

            {[
              ["profileLayout", "PROFILE LAYOUT", [
                ["standard", "Standard"],
                ["compact", "Compact"],
                ["wide", "Wide identity"]
              ]],
              ["nameSize", "DISPLAY NAME SIZE", [
                ["small", "Small"],
                ["medium", "Medium"],
                ["large", "Large"]
              ]]
            ].map(([field, label, options]) => (
              <div className="ttpe-field" key={field}>
                <label>{label}</label>

                <div className="ttpe-choice-row">
                  {options.map(([value, title]) => (
                    <button
                      type="button"
                      key={value}
                      className={
                        form[field] === value ? "selected" : ""
                      }
                      onClick={() => updateField(field, value)}
                    >
                      {title}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            <div className="ttpe-field">
              <label>TYPEFACE</label>

              <select
                value={form.fontFamily}
                onChange={e =>
                  updateField("fontFamily", e.target.value)
                }
              >
                <option value="space">Space Grotesk</option>
                <option value="dm">DM Sans</option>
                <option value="serif">Serif</option>
                <option value="mono">Monospace</option>
              </select>
            </div>

          </section>

          {/* DECORATIONS */}

          <section className="ttpe-settings-group">

            <div className="ttpe-section-heading has-icon">
              <span className="ttpe-section-icon"><Icon name="pen" size={18} /></span>
              <div>
                <h2>Links</h2>
                <p>Where people can find you.</p>
              </div>
            </div>

            {/* out30: profile label, website and Telegram removed; only X / Twitter stays. */}
            {[
              ["twitter", "X / TWITTER URL", "https://x.com/username"]
            ].map(([field, label, placeholder]) => (
              <div className="ttpe-field" key={field}>
                <label>{label}</label>

                <input
                  type="url"
                  value={form[field]}
                  onChange={e =>
                    updateField(field, e.target.value)
                  }
                  placeholder={placeholder}
                />
              </div>
            ))}

          </section>

          {message && (
            <div
              className={`ttpe-message ${
                /successfully|uploaded/i.test(message)
                  ? "success"
                  : "error"
              }`}
              role="status"
              aria-live="polite"
            >
              {message.startsWith("PREMIUM: ") ? <>{message.slice(9)} <button type="button" className="ttpe-link-button" onClick={() => openPremium()}>See Premium</button></> : message}
            </div>
          )}

          <div className="ttpe-save-row">
            <div>
              <strong>Publish your profile</strong>
              <span>
                Your customisation settings will be saved to your account.
              </span>
            </div>

            <button
              type="submit"
              className="ttpe-save-button"
              disabled={saving || Boolean(uploading)}
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>

        </form>
              <div className="ttpe-mobile-actions">
          <button type="button" className="ttpe-add-account" onClick={() => onAddAccount?.()}><Icon name="plus" size={16} /> Add another account</button>
          <button type="button" className="ttpe-logout-button" onClick={onLogout}><Icon name="logout" size={16} /> Log out</button>
        </div>
      </main>
    </div>
  );
}