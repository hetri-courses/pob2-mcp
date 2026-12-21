import { xpNumber } from "./maps.mjs";

export const interval = 15 * 60_000;
const league = "SSF Conquerors of Wraeclast";

export function cutoffXP(value) {
  const text = String(value ?? "").trim();
  // Accept an XP value or one copied final row, never a different rank.
  if (/^#?1,?000\s+\S.*\s+\d{1,3}\s+[\d,]+$/u.test(text)) {
    return xpNumber(text.split(/\s+/).at(-1));
  }
  if (!/^[\d, ]+$/.test(text))
    throw Error("Paste the XP value or just the rank 1,000 row.");
  return xpNumber(text);
}

// A publisher with permission to redistribute the cutoff can serve a small
// snapshot. Never send the player's data or contact the game website.
export async function fetchCutoff(url, request = fetch, now = Date.now()) {
  const u = new URL(url);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    /(^|\.)(pathofexile2?\.com|poe\.ninja)\.?$/i.test(u.hostname)
  )
    throw Error("Use an authorized HTTPS snapshot feed.");
  const res = await request(u, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw Error("Feed unavailable");
  const data = await res.json();
  if (
    data.realm !== "poe2" ||
    data.league !== league ||
    data.rank !== 1000 ||
    !Number.isSafeInteger(data.at) ||
    data.at > now ||
    now - data.at > interval * 2 ||
    !Number.isSafeInteger(data.cutoff) ||
    data.cutoff <= 0
  )
    throw Error("Invalid or stale cutoff");
  return {
    at: data.at,
    cutoff: xpNumber(data.cutoff),
    player: null,
    source: "Feed",
  };
}
