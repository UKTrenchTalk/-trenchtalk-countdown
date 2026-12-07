import { Fragment, useEffect, useState } from "react";
import { LEGAL_DOCS, LEGAL_EFFECTIVE_DATE, LEGAL_VERSION, legalPath } from "./legalContent.js";
import "./legal.css";

// Renders **bold** safely (React escapes everything else).
export function RichText({ text }) {
  return String(text).split(/(\*\*.+?\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : <Fragment key={index}>{part}</Fragment>
  );
}

export function LegalBlock({ block }) {
  if (Array.isArray(block)) return <ul>{block.map((item, index) => <li key={index}><RichText text={item} /></li>)}</ul>;
  if (block && typeof block === "object") return <div className="tt-legal-note"><RichText text={block.note} /></div>;
  return <p><RichText text={block} /></p>;
}

export default function LegalPage({ docId = "terms", onDocChange }) {
  const [active, setActive] = useState(LEGAL_DOCS.some(item => item.id === docId) ? docId : "terms");
  useEffect(() => { if (LEGAL_DOCS.some(item => item.id === docId)) setActive(docId); }, [docId]);
  const current = LEGAL_DOCS.find(item => item.id === active) || LEGAL_DOCS[0];

  function choose(id) {
    setActive(id);
    onDocChange?.(id);
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }

  return (
    <section className="tt-standard-page tt-legal-page">
      <div className="tt-page-heading">
        <div>
          <span className="tt-eyebrow">LEGAL &amp; SAFETY</span>
          <h1>{current.title}</h1>
          <p>Version {LEGAL_VERSION} · Effective {LEGAL_EFFECTIVE_DATE}</p>
        </div>
        <a className="tt-legal-public" href={legalPath(current.id)} target="_blank" rel="noopener noreferrer">Public page ↗</a>
      </div>

      <div className="tt-market-tabs tt-legal-tabs" role="tablist" aria-label="Legal documents">
        {LEGAL_DOCS.map(item => (
          <button key={item.id} type="button" role="tab" aria-selected={item.id === current.id} className={item.id === current.id ? "selected" : ""} onClick={() => choose(item.id)}>
            {item.short}
          </button>
        ))}
      </div>

      <article className="tt-legal-card" key={current.id}>
        <p className="tt-legal-summary"><RichText text={current.summary} /></p>
        {current.sections.length > 4 && (
          <nav className="tt-legal-toc" aria-label="Contents">
            {current.sections.map((section, index) => <a key={index} href={`#tt-legal-${current.id}-${index}`}>{section.heading}</a>)}
          </nav>
        )}
        {current.sections.map((section, index) => (
          <section key={index} id={`tt-legal-${current.id}-${index}`} className="tt-legal-section">
            <h2>{section.heading}</h2>
            {section.blocks.map((block, blockIndex) => <LegalBlock key={blockIndex} block={block} />)}
          </section>
        ))}
      </article>
    </section>
  );
}
