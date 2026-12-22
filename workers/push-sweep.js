// TC-103b: Cloudflare Worker "trenchtalk-push-sweep".
// Cron Trigger */5 * * * * (every 5 minutes): asks the TrenchTalk push endpoint to run its unacknowledged-notification
// resend check, so resends happen 24/7 even when nobody has TrenchTalk open.
// Secret binding: PUSH_SWEEP_SECRET (same value as the Pages project's PUSH_SWEEP_SECRET).
const ENDPOINT = "https://www.trenchtalk.live/api/notify";

async function runSweep(env) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Sweep-Secret": env.PUSH_SWEEP_SECRET || "" },
    body: JSON.stringify({ action: "sweep" }),
  });
  const text = await res.text();
  console.log("push sweep", res.status, text.slice(0, 300));
  return { status: res.status, text };
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runSweep(env));
  },
  // Manual trigger for checks: requires the same secret.
  async fetch(request, env) {
    if (request.method !== "POST" || !env.PUSH_SWEEP_SECRET || request.headers.get("X-Sweep-Secret") !== env.PUSH_SWEEP_SECRET) {
      return new Response("Not found", { status: 404 });
    }
    const r = await runSweep(env);
    return new Response(r.text, { status: r.status, headers: { "Content-Type": "application/json" } });
  },
};
