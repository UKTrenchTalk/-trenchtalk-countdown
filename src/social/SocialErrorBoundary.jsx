import React, { Component, useEffect, useRef, useState } from "react";

/**
 * Wave 8: Crash-proof, theme-aware Error Boundary for Social Hub v2 surfaces
 * (Messages, Communities, Live Streams, Voice Rooms, Call Overlay).
 * Isolates unexpected runtime errors or bad payloads so the rest of TrenchTalk
 * stays 100% alive with a 1-click recovery card.
 */
export default class SocialErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error) {
    const raw = error && error.message ? String(error.message) : "";
    return {
      hasError: true,
      errorMessage: raw.length > 160 ? raw.slice(0, 157) + "…" : raw,
    };
  }

  componentDidCatch(error, info) {
    const label = this.props.surface || "Social Hub";
    console.error(`[SocialErrorBoundary:${label}]`, error, info?.componentStack || "");
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: "" });
    if (typeof this.props.onReset === "function") {
      try {
        this.props.onReset();
      } catch {
        // Ignore reset callback errors so recovery always completes
      }
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const surface = this.props.surface || "Social Hub";
    const compact = Boolean(this.props.compact);

    return (
      <div
        className={`ttsh-err-card${compact ? " is-compact" : ""}`}
        role="alert"
        aria-live="assertive"
      >
        <div className="ttsh-err-icon" aria-hidden="true">!</div>
        <div className="ttsh-err-body">
          <h3 className="ttsh-err-title">Something glitched in {surface}</h3>
          <p className="ttsh-err-desc">
            The rest of TrenchTalk is still running smoothly. Reload this view to jump right back in.
          </p>
          {this.state.errorMessage ? (
            <code className="ttsh-err-detail">{this.state.errorMessage}</code>
          ) : null}
        </div>
        <button
          type="button"
          className="ttsh-err-btn"
          onClick={this.handleReload}
        >
          Reload view
        </button>
      </div>
    );
  }
}

/**
 * Wave 8: Subtle Offline / Reconnecting status pill for Social Hub.
 * Completely invisible while online; appears smoothly when offline and
 * briefly flashes "Back online" when connectivity returns.
 */
export function SocialOfflineBar({ active = true }) {
  const [status, setStatus] = useState(() => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return "offline";
    }
    return "online";
  });
  const timerRef = useRef(null);
  const wasOfflineRef = useRef(status === "offline");

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const handleOffline = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      wasOfflineRef.current = true;
      setStatus("offline");
    };

    const handleOnline = () => {
      if (!wasOfflineRef.current) {
        setStatus("online");
        return;
      }
      wasOfflineRef.current = false;
      setStatus("restored");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setStatus("online");
        timerRef.current = null;
      }, 2600);
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  if (!active || status === "online") return null;

  const restored = status === "restored";
  return (
    <div
      className={`ttsh-offline-bar${restored ? " is-restored" : ""}`}
      role="status"
      aria-live="polite"
    >
      <span className="ttsh-offline-dot" aria-hidden="true" />
      <span>{restored ? "Back online" : "Connection lost — reconnecting…"}</span>
    </div>
  );
}
