// TC-108: coin logo that never shows a broken-image icon.
// IPFS links (ipfs://..., ipfs.io, dweb.link, cf-ipfs.com, pinata, ...) are retried through several
// public gateways, starting with Pinata (ipfs.io / dweb.link now answer 429 Too Many Requests for
// browser image loads). If every source fails, a clean ticker monogram is shown instead.
import { useEffect, useMemo, useState } from "react";

const IPFS_GATEWAYS = [
  "https://gateway.pinata.cloud/ipfs/",
  "https://ipfs.io/ipfs/",
  "https://dweb.link/ipfs/"
];
const CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{20,})(\/.*)?$/;

/** Ordered list of URLs to try for a coin image. */
export function coinImageSources(src) {
  const raw = String(src || "").trim();
  if (!raw) return [];
  let path = "";
  if (/^ipfs:\/\//i.test(raw)) path = raw.replace(/^ipfs:\/\/(ipfs\/)?/i, "");
  else {
    const m = raw.match(/^(?:https?:)?\/\/[^/]+\/ipfs\/(.+)$/i) || raw.match(/^\/ipfs\/(.+)$/i);
    if (m) path = m[1];
  }
  if (path && CID.test(path)) {
    const list = IPFS_GATEWAYS.map((g) => g + path);
    if (/^https:\/\//i.test(raw) && !list.includes(raw)) list.push(raw);
    return list;
  }
  return [raw];
}

export default function CoinLogo({ src, symbol, className = "", fallbackClassName, fallback, alt = "", onFail, onError, ...rest }) {
  const sources = useMemo(() => coinImageSources(src), [src]);
  const key = sources.join("|");
  const [index, setIndex] = useState(0);
  useEffect(() => { setIndex(0); }, [key]);
  const url = sources[index];
  if (!url) {
    if (fallback !== undefined) return fallback;
    return <span className={fallbackClassName || className} aria-hidden="true">{String(symbol || "?").slice(0, 3)}</span>;
  }
  return (
    <img
      {...rest}
      className={className}
      src={url}
      alt={alt}
      onError={(event) => {
        if (index + 1 < sources.length) setIndex(index + 1);
        else { setIndex(sources.length); onFail?.(event); onError?.(event); }
      }}
    />
  );
}
