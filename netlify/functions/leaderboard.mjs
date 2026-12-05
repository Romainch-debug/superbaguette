// Classement mondial : les 50 meilleurs joueurs, classés selon le total de baguettes produites.
// Un pseudo qui appartient à un compte ne peut être utilisé que par le propriétaire du compte.
import { getStore } from "@netlify/blobs";

const json = (o, s = 200) =>
  new Response(JSON.stringify(o), {
    status: s,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
const clean = (n) => String(n || "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 16);
const keyOf = (n) => "acc-" + n.toLowerCase().replace(/ /g, "_"); // même clé que account.mjs
const MAX_PLAYERS = 3000;

export default async (req) => {
  const store = getStore("baguette-classement");
  const url = new URL(req.url);
  const board = (await store.get("board", { type: "json" })) || {};

  if (req.method === "POST") {
    let b;
    try { b = await req.json(); } catch { return json({ error: "Requête invalide" }, 400); }
    const id = String(b.id || "").slice(0, 64);
    const name = clean(b.name);
    const score = Number(b.score);
    const stars = Math.max(0, Math.min(100000, Math.floor(Number(b.stars) || 0)));
    if (!id || name.length < 3 || !Number.isFinite(score) || score < 0 || score > 1e30) {
      return json({ error: "Données invalides" }, 400);
    }
    // Pseudo réservé par un compte ?
    const acc = await getStore("baguette-comptes").get(keyOf(name), { type: "json" });
    if (acc && acc.pid && acc.pid !== id) {
      return json({ error: "Ce pseudo appartient à un compte : connecte-toi pour l'utiliser." }, 403);
    }
    const old = board[id];
    board[id] = {
      name,
      score: old ? Math.max(old.score, score) : score,
      stars: old ? Math.max(old.stars, stars) : stars,
      t: Date.now(),
    };
    const ids = Object.keys(board);
    if (ids.length > MAX_PLAYERS) {
      ids.sort((a, c) => board[a].score - board[c].score)
        .slice(0, ids.length - MAX_PLAYERS)
        .forEach((k) => delete board[k]);
    }
    await store.setJSON("board", board);
  }

  const rows = Object.entries(board).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.score - a.score);
  const me = url.searchParams.get("id");
  const idx = me ? rows.findIndex((r) => r.id === me) : -1;
  return json({
    top: rows.slice(0, 50).map(({ name, score, stars }) => ({ name, score, stars })),
    total: rows.length,
    me: idx >= 0 ? { rank: idx + 1 } : null,
  });
};
