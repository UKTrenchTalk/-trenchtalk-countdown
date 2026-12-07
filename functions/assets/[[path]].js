// out14: never let a missing /assets/* file fall back to index.html.
// During a deploy (or for an old cached page) the browser can ask for a hashed JS/CSS file that no longer exists.
// Cloudflare Pages' SPA fallback would answer with index.html (200, text/html); with the immutable cache header,
// Chrome then keeps that HTML as the "script" and the site stays blank. Return a real, uncached 404 instead.
export async function onRequest(context) {
  const res = await context.next();
  const type = res.headers.get("content-type") || "";
  if (res.status === 404 || type.includes("text/html")) {
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  }
  // Real build file: keep the long-lived caching (public/_headers is not applied to Function responses).
  const out = new Response(res.body, res);
  if (res.status === 200) out.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  out.headers.set("X-Content-Type-Options", "nosniff");
  return out;
}
