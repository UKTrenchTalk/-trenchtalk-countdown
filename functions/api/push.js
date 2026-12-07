// out16: the old free-text /api/push endpoint is retired (any signed-in user could send any text to anyone).
// Pushes now go through /api/notify, which builds the text server-side from the Firestore doc that triggered it.
const gone = () => new Response(JSON.stringify({ error: "Retired. Use /api/notify." }), {
  status: 410, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
export const onRequestGet = gone;
export const onRequestPost = gone;
