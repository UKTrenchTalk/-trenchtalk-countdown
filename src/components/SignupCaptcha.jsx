// Interactive anti-bot captcha for TrenchTalk signup.
// Automatically renders Cloudflare Turnstile when VITE_TURNSTILE_SITE_KEY is configured,
// and falls back to a sleek server-signed Slide-to-Verify challenge so it works out of the box.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { humanCheckAvailable } from "../security/turnstile.js";
import { TurnstileWidget } from "./HumanCheck.jsx";

export default function SignupCaptcha({ onChange, resetKey = 0, disabled = false }) {
  const useTurnstile = humanCheckAvailable();
  const [challenge, setChallenge] = useState(null);
  const [loading, setLoading] = useState(!useTurnstile);
  const [error, setError] = useState("");
  const [pos, setPos] = useState(4);
  const [dragging, setDragging] = useState(false);
  const [verified, setVerified] = useState(false);

  const trackRef = useRef(null);
  const dragStartRef = useRef(0);
  const posRef = useRef(4);

  const fetchChallenge = useCallback(async () => {
    if (useTurnstile) return;
    setLoading(true);
    setError("");
    setVerified(false);
    setPos(4);
    posRef.current = 4;
    onChange?.(null);
    try {
      const res = await fetch("/api/signup-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "challenge" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Could not load human check.");
      setChallenge(data);
    } catch (e) {
      setError(e?.message || "Could not load human check. Tap retry.");
      setChallenge(null);
    } finally {
      setLoading(false);
    }
  }, [useTurnstile, onChange]);

  useEffect(() => {
    if (useTurnstile) {
      setVerified(false);
      setError("");
      onChange?.(null);
    } else {
      fetchChallenge();
    }
  }, [resetKey, useTurnstile, fetchChallenge]); // eslint-disable-line react-hooks/exhaustive-deps

  const pctFromClientX = (clientX) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 44) return 4;
    const usable = rect.width - 44;
    const raw = ((clientX - rect.left - 22) / usable) * 100;
    return Math.max(2, Math.min(96, Math.round(raw * 10) / 10));
  };

  const finishSlide = (finalPos) => {
    if (!challenge) return;
    const durationMs = Math.max(0, Date.now() - (dragStartRef.current || Date.now()));
    const target = Number(challenge.targetX);
    if (Date.now() > Number(challenge.expiresAt)) {
      setError("Check expired — refreshing…");
      fetchChallenge();
      return;
    }
    if (Math.abs(finalPos - target) <= 6.5 && durationMs >= 140) {
      setPos(target);
      posRef.current = target;
      setVerified(true);
      setError("");
      onChange?.({
        type: "slider",
        challengeId: challenge.challengeId,
        targetX: target,
        expiresAt: challenge.expiresAt,
        signature: challenge.signature,
        userX: finalPos,
        durationMs,
      });
    } else {
      setError(durationMs < 140 ? "Slide smoothly into the lime zone." : "Almost! Align the handle with the lime zone.");
      setPos(4);
      posRef.current = 4;
      onChange?.(null);
    }
  };

  const onPointerDown = (e) => {
    if (disabled || loading || verified || !challenge) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    dragStartRef.current = Date.now();
    setDragging(true);
    setError("");
    const next = pctFromClientX(e.clientX);
    setPos(next);
    posRef.current = next;
  };

  const onPointerMove = (e) => {
    if (!dragging) return;
    const next = pctFromClientX(e.clientX);
    setPos(next);
    posRef.current = next;
  };

  const onPointerUp = (e) => {
    if (!dragging) return;
    setDragging(false);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    finishSlide(posRef.current);
  };

  const onKeyDown = (e) => {
    if (disabled || loading || verified || !challenge) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      if (!dragStartRef.current) dragStartRef.current = Date.now() - 250;
      const step = e.shiftKey ? 5 : 2;
      const next = Math.max(2, Math.min(96, posRef.current + (e.key === "ArrowRight" ? step : -step)));
      setPos(next);
      posRef.current = next;
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!dragStartRef.current) dragStartRef.current = Date.now() - 300;
      finishSlide(posRef.current);
    }
  };

  if (useTurnstile) {
    return (
      <div className="tt-cap-box">
        <div className="tt-cap-head">
          <span>Human verification</span>
          {verified && <em className="tt-cap-ok">Verified</em>}
        </div>
        <TurnstileWidget
          key={resetKey}
          action="signup"
          onToken={(token) => {
            setVerified(true);
            setError("");
            onChange?.({ type: "turnstile", token });
          }}
          onError={(msg) => {
            setVerified(false);
            setError(msg || "Captcha failed. Please try again.");
            onChange?.(null);
          }}
        />
        {error && <p className="tt-cap-err" role="alert">{error}</p>}
      </div>
    );
  }

  return (
    <div className={`tt-cap-box ${verified ? "is-ok" : ""}`}>
      <div className="tt-cap-head">
        <span>{verified ? "Human check verified" : "Slide into the glowing zone to verify"}</span>
        <button
          type="button"
          className="tt-cap-refresh"
          onClick={fetchChallenge}
          disabled={disabled || loading}
          aria-label="New human check"
          title="New check"
        >
          ↻
        </button>
      </div>

      <div
        ref={trackRef}
        className={`tt-cap-track ${dragging ? "is-drag" : ""} ${verified ? "is-ok" : ""}`}
      >
        <div className="tt-cap-fill" style={{ width: `calc((100% - 44px) * ${(pos / 100).toFixed(4)} + 22px)` }} />
        {challenge && (
          <div
            className="tt-cap-target"
            style={{ left: `calc((100% - 44px) * ${(Number(challenge.targetX) / 100).toFixed(4)})` }}
            aria-hidden="true"
          />
        )}
        <span className="tt-cap-hint" aria-hidden="true">
          {loading ? "Loading check…" : verified ? "Verified" : "Drag →"}
        </span>
        <button
          type="button"
          role="slider"
          aria-label="Slide to verify you are human"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pos)}
          aria-valuetext={verified ? "Verified" : `${Math.round(pos)}%`}
          disabled={disabled || loading || !challenge}
          className="tt-cap-thumb"
          style={{ left: `calc((100% - 44px) * ${(pos / 100).toFixed(4)})` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
        >
          {verified ? "✓" : "→"}
        </button>
      </div>

      {error && <p className="tt-cap-err" role="alert">{error}</p>}
    </div>
  );
}
