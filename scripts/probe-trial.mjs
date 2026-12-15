const MUSIC_U = process.env.TEST_MUSIC_U;
const ids = process.env.TEST_IDS || "[287398,139162]";
const r = await fetch("https://music.163.com/api/song/enhance/player/url?ids=" + encodeURIComponent(ids) + "&br=320000", {
  headers: { "User-Agent": "Mozilla/5.0 Chrome/122", Referer: "https://music.163.com", Cookie: "MUSIC_U=" + MUSIC_U }
});
const j = await r.json();
for (const d of j.data ?? []) {
  console.log("id:", d.id, "| url:", d.url ? "yes" : "null", "| freeTrial:", JSON.stringify(d.freeTrialInfo), "| level:", d.level, "| br:", d.br, "| size:", d.size);
}
