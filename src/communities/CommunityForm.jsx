// Create / edit a community. Icon + banner use the existing Cloudinary uploader.
import { useEffect, useRef, useState } from "react";
import { uploadProfileImage } from "../Services/cloudinaryService.js";
import { BASE58, MAX_TAGS, RESERVED_SLUGS, SLUG_RE, cleanTags, slugAvailable, slugify } from "./communityService.js";
import { tokenInfo } from "./tokenGate.js";

export default function CommunityForm({ initial = null, submitLabel = "Create community", busyLabel = "Creating…", onSubmit, onCancel, isOwner = true }) {
  const editing = Boolean(initial);
  const [form, setForm] = useState(() => ({
    name: initial?.name || "", slug: initial?.slug || initial?.id || "", description: initial?.description || "",
    iconUrl: initial?.iconUrl || "", bannerUrl: initial?.bannerUrl || "", visibility: initial?.visibility || "public",
    tokenMint: initial?.tokenMint || "", tokenSymbol: initial?.tokenSymbol || "", tokenName: initial?.tokenName || "",
    holderMinAmount: initial?.holderMinAmount || "", tags: (initial?.tags || []).join(", ")
  }));
  const [slugTouched, setSlugTouched] = useState(editing);
  const [slugState, setSlugState] = useState(editing ? "ok" : "idle"); // idle | checking | ok | taken | invalid
  const [token, setToken] = useState(null);
  const [tokenState, setTokenState] = useState("idle");
  const [uploading, setUploading] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const iconInput = useRef(null);
  const bannerInput = useRef(null);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));

  useEffect(() => { if (!slugTouched && !editing) set("slug", slugify(form.name)); }, [form.name, slugTouched, editing]);

  useEffect(() => {
    if (editing) return undefined;
    const slug = form.slug;
    if (!slug) { setSlugState("idle"); return undefined; }
    if (!SLUG_RE.test(slug) || RESERVED_SLUGS.has(slug)) { setSlugState("invalid"); return undefined; }
    setSlugState("checking");
    let live = true;
    const timer = setTimeout(async () => { const ok = await slugAvailable(slug); if (live) setSlugState(ok ? "ok" : "taken"); }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [form.slug, editing]);

  useEffect(() => {
    const mint = form.tokenMint.trim();
    if (!mint) { setToken(null); setTokenState("idle"); return undefined; }
    if (!BASE58.test(mint)) { setToken(null); setTokenState("invalid"); return undefined; }
    setTokenState("checking");
    let live = true;
    const timer = setTimeout(async () => {
      const info = await tokenInfo(mint);
      if (!live) return;
      setToken(info); setTokenState(info ? "ok" : "unknown");
      if (info) setForm(current => ({ ...current, tokenSymbol: info.symbol, tokenName: info.name }));
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [form.tokenMint]);

  async function upload(kind, file) {
    if (!file) return;
    setError(""); setUploading(kind);
    try {
      const result = await uploadProfileImage(file, kind === "icon" ? "avatar" : "banner");
      set(kind === "icon" ? "iconUrl" : "bannerUrl", result.url);
    } catch (uploadError) { setError(uploadError.message || "Upload failed."); }
    finally { setUploading(""); }
  }

  const tags = cleanTags(form.tags);
  const nameOk = form.name.trim().length >= 3;
  const canSubmit = nameOk && (editing || slugState === "ok") && !uploading && !busy && tokenState !== "invalid" && tokenState !== "checking";

  async function submit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true); setError("");
    try { await onSubmit({ ...form, tags }); }
    catch (submitError) {
      console.error(submitError);
      setError(submitError?.code === "permission-denied" ? (editing ? "You don't have permission to change these settings." : "That name was just taken, or something didn't validate. Try another URL.") : (submitError.message || "Something went wrong."));
    } finally {
      // out13: always clear the busy state (editing used to stay on "Saving…" after a successful save).
      setBusy(false);
    }
  }

  return (
    <form className="tt-cm-form" onSubmit={submit}>
      <div className="tt-cm-form-preview">
        <button type="button" className="tt-cm-form-banner" style={form.bannerUrl ? { backgroundImage: `url(${JSON.stringify(form.bannerUrl)})` } : undefined} onClick={() => bannerInput.current?.click()} aria-label="Upload banner">
          <span>{uploading === "banner" ? "Uploading…" : form.bannerUrl ? "Change banner" : "Add a banner"}</span>
        </button>
        <button type="button" className="tt-cm-form-icon" onClick={() => iconInput.current?.click()} aria-label="Upload icon">
          {form.iconUrl ? <img src={form.iconUrl} alt="" /> : <span>{uploading === "icon" ? "…" : (form.name.trim()[0] || "+").toUpperCase()}</span>}
        </button>
        <input ref={iconInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={e => { upload("icon", e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={bannerInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={e => { upload("banner", e.target.files?.[0]); e.target.value = ""; }} />
      </div>

      <label className="tt-cm-field">
        <span>Name</span>
        <input value={form.name} maxLength={40} onChange={e => set("name", e.target.value)} placeholder="e.g. Goober Army" autoFocus={!editing} required />
        <small>{form.name.length}/40</small>
      </label>

      <label className="tt-cm-field">
        <span>URL</span>
        <div className={`tt-cm-slug ${editing ? "is-locked" : ""}`}>
          <b>trenchtalk.live/c/</b>
          <input value={form.slug} disabled={editing} maxLength={32} onChange={e => { setSlugTouched(true); set("slug", slugify(e.target.value)); }} placeholder="goober-army" aria-describedby="tt-cm-slug-state" />
        </div>
        <small id="tt-cm-slug-state" className={`tt-cm-slug-state is-${slugState}`}>
          {editing ? "The URL can't be changed." : slugState === "checking" ? "Checking…" : slugState === "ok" ? "✓ Available" : slugState === "taken" ? "That URL is taken." : slugState === "invalid" ? "3–32 characters: letters, numbers and dashes." : "Lowercase letters, numbers and dashes."}
        </small>
      </label>

      <label className="tt-cm-field">
        <span>Description</span>
        <textarea value={form.description} maxLength={300} rows={3} onChange={e => set("description", e.target.value)} placeholder="What's this community about?" />
        <small>{form.description.length}/300</small>
      </label>

      <fieldset className="tt-cm-field tt-cm-visibility">
        <span>Who can see posts</span>
        <label className={form.visibility === "public" ? "selected" : ""}><input type="radio" name="visibility" checked={form.visibility === "public"} onChange={() => set("visibility", "public")} /><b>Public</b><small>Anyone can read and join.</small></label>
        <label className={form.visibility === "private" ? "selected" : ""}><input type="radio" name="visibility" checked={form.visibility === "private"} onChange={() => set("visibility", "private")} /><b>Private</b><small>People request to join; mods approve.</small></label>
      </fieldset>

      <label className="tt-cm-field">
        <span>Linked token CA <em>optional</em></span>
        <input value={form.tokenMint} onChange={e => set("tokenMint", e.target.value.trim())} placeholder="Paste a Solana contract address" spellCheck="false" autoComplete="off" />
        <small className={`tt-cm-token-state is-${tokenState}`}>
          {tokenState === "checking" ? "Looking up token…" : tokenState === "ok" ? `✓ ${token.name} ($${token.symbol})` : tokenState === "unknown" ? "Valid address, but no token data found yet." : tokenState === "invalid" ? "That doesn't look like a Solana address." : "Shows a live price card and unlocks the Holder role."}
        </small>
      </label>

      {form.tokenMint && tokenState !== "invalid" && (
        <label className="tt-cm-field">
          <span>Holder role minimum <em>optional</em></span>
          <input type="number" min="0" step="any" value={form.holderMinAmount} onChange={e => set("holderMinAmount", e.target.value)} placeholder="Any amount" />
          <small>Members holding at least this many tokens can verify for the Holder badge (read-only wallet check).</small>
        </label>
      )}

      <label className="tt-cm-field">
        <span>Tags <em>up to {MAX_TAGS}</em></span>
        <input value={form.tags} onChange={e => set("tags", e.target.value)} placeholder="memecoins, solana, art" />
        {tags.length > 0 && <div className="tt-cm-tag-row">{tags.map(tag => <span key={tag} className="tt-cm-tag">#{tag}</span>)}</div>}
      </label>

      {!isOwner && editing && <p className="tt-cm-note">Only the owner can delete the community.</p>}
      {error && <p className="tt-cm-error" role="alert">{error}</p>}
      <div className="tt-cm-form-actions">
        {onCancel && <button type="button" className="tt-button-ghost" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="tt-button-primary" disabled={!canSubmit}>{busy ? busyLabel : submitLabel}</button>
      </div>
    </form>
  );
}
