const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { pruneExpiredFromMaps, withSpotifySnapshot } = vm.runInNewContext(
  fs.readFileSync(require.resolve("../adapters.js"), "utf8") +
    "\n;({pruneExpiredFromMaps, withSpotifySnapshot})",
  { URL, setTimeout, clearTimeout },
);
const now = Date.now();
const ago = (mins) => now - mins * 60000;
const spotify = {
  id: 1,
  tabId: 1,
  url: "https://open.spotify.com/playlist/demo",
  site: "spotify",
  title: "Song",
  hasMedia: true,
  isPlaying: false,
};
const watch = (id) => ({
  id,
  tabId: id,
  url: "https://www.youtube.com/watch?v=" + id,
  site: "youtube",
  isPlaying: false,
});
const cache = {
  1: spotify,
  2: watch(2),
  3: watch(3),
  4: watch(4),
  5: watch(5),
  6: { ...watch(6), isPlaying: true },
};
const state = {
  cache,
  activeIds: [1, 2, 3, 4, 5, 6],
  lastActiveAt: { 1: ago(179), 2: ago(4), 3: ago(3), 4: ago(2), 5: ago(1), 6: ago(500) },
  now,
};
const result = pruneExpiredFromMaps(state);
assert.deepEqual(Object.keys(result.cache), ["1", "3", "4", "5", "6"]);
assert.equal(result.lastActiveAt[1], ago(179));
const single = { cache: { 1: spotify }, activeIds: [1], lastActiveAt: { 1: ago(179) }, now };
const prune = (tab, changes = {}) =>
  pruneExpiredFromMaps({ ...single, liveTabMap: new Map([[1, tab]]), ...changes });
assert.equal(prune(null).activeIds.length, 0);
assert.equal(prune(watch(1)).activeIds.length, 0);
assert.equal(prune({ ...spotify, discarded: true }).cache[1].needsWake, true);
assert.equal(prune({ ...spotify, frozen: true }).cache[1].needsWake, true);
assert.equal(prune({ ...spotify, discarded: true }, { lastActiveAt: { 1: ago(181) } }).activeIds.length, 0);
assert.equal(prune(spotify, { cache: {}, activeIds: [], dismissedIds: [1] }).cache[1], undefined);
assert.equal(prune(spotify, { cache: {} }).cache[1].site, "spotify");
assert.equal(withSpotifySnapshot(spotify, null, spotify, true).title, "Song");
assert.equal(withSpotifySnapshot(spotify, null, null, false), null);
for (const [item, minutes] of [
  [watch(1), 45],
  [{ ...watch(1), url: "https://www.youtube.com/shorts/abc" }, 10],
  [spotify, 180],
]) {
  for (const delta of [-1, 1]) {
    const keep = prune(item, { cache: { 1: item }, lastActiveAt: { 1: ago(minutes) - delta } });
    assert.equal(keep.activeIds.length, delta < 0 ? 1 : 0);
  }
}
console.log("TTL, cap, missing metadata, navigation, close and dismissal checks passed");
