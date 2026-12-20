// Crisp, native SVG reaction icons for TrenchTalk (keeps underlying emoji keys compatible with Firestore).
export function ReactionIcon({ emoji, size = 16 }) {
  switch (emoji) {
    case "👍":
      return (
        <svg className="tt-rx-svg is-thumb" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 10v11" />
          <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
        </svg>
      );
    case "❤️":
      return (
        <svg className="tt-rx-svg is-heart" viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
        </svg>
      );
    case "😂":
      return (
        <svg className="tt-rx-svg is-laugh" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" />
          <path d="M8 14s1.5 3 4 3 4-3 4-3H8z" fill="currentColor" />
          <path d="M8.5 9.5l1.5 1-1.5 1" />
          <path d="M15.5 9.5l-1.5 1 1.5 1" />
        </svg>
      );
    case "🔥":
      return (
        <svg className="tt-rx-svg is-fire" viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
          <path d="M12.5 2.2c.4 3-1.4 4.8-2.6 6.1-1.4 1.5-2.4 2.8-2.4 5.2a4.5 4.5 0 0 0 9 0c0-2-.9-3.6-2-5-.2 1.1-.8 2-1.7 2.4.6-2.4 1.5-5.6-.3-8.7z" />
          <path d="M12 22c-3.9 0-7-3.1-7-7 0-2.8 1.5-5.2 3.3-7.1.3-.3.8-.1.8.4-.1 1.1.3 2.1 1 2.7C11.6 8.8 13.6 6.4 13 2.6c-.1-.5.5-.8.9-.5C17.4 4.8 19 8.7 19 13.5 19 18.2 15.9 22 12 22z" opacity="0.25" />
        </svg>
      );
    case "👀":
      return (
        <svg className="tt-rx-svg is-eyes" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" fill="currentColor" />
        </svg>
      );
    case "🎉":
      return (
        <svg className="tt-rx-svg is-spark" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m12 3 1.9 4.8L19 9.7l-4.2 3.1 1.3 5.2L12 15.1 7.9 18l1.3-5.2L5 9.7l5.1-1.9L12 3z" fill="currentColor" fillOpacity="0.2" />
        </svg>
      );
    default:
      return <span>{emoji}</span>;
  }
}

export const REACTION_LABELS = {
  "👍": "Like",
  "❤️": "Love",
  "😂": "Haha",
  "🔥": "Fire",
  "👀": "Eyes",
  "🎉": "Celebrate",
};
