// Comptes du jeu : pseudo + code secret (sans e-mail) et sauvegarde dans le cloud.
// Le code secret n'est jamais stocké en clair : seulement son empreinte (scrypt + sel).
import { getStore } from "@netlify/blobs";
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

const json = (o, s = 200) =>
  new Response(JSON.stringify(o), {
    status: s,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
const clean = (n) => String(n || "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 16);
const keyOf = (n) => "acc-" + n.toLowerCase().replace(/ /g, "_");
const hashOf = (secret, salt) => scryptSync(secret, salt, 32);
const MAX_SAVE = 300000; // octets

export default async (req) => {
  // Pratique pour vérifier que le serveur est bien en ligne : ouvrir l'adresse dans le navigateur.
  if (req.method === "GET") return json({ ok: true, service: "comptes" });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  let b;
  try { b = await req.json(); } catch { return json({ error: "Requête invalide" }, 400); }

  const name = clean(b.name);
  const secret = String(b.secret || "");
  if (name.length < 3 || secret.length < 6 || secret.length > 64) {
    return json({ error: "Pseudo (3 à 16 caractères) ou code secret (6 minimum) invalide" }, 400);
  }

  const store = getStore("baguette-comptes");
  const k = keyOf(name);
  const acc = await store.get(k, { type: "json" });
  const pidOf = (d) => (d && typeof d.pid === "string" ? d.pid.slice(0, 64) : "");

  if (b.action === "register") {
    if (acc) return json({ error: "Ce pseudo est déjà pris" }, 409);
    if (b.data && JSON.stringify(b.data).length > MAX_SAVE) return json({ error: "Sauvegarde trop volumineuse" }, 413);
    const salt = randomBytes(16);
    await store.setJSON(k, {
      name, salt: salt.toString("hex"), hash: hashOf(secret, salt).toString("hex"),
      pid: pidOf(b.data), data: b.data ?? null, t: Date.now(),
    });
    return json({ ok: true });
  }

  if (!acc) return json({ error: "Pseudo ou code secret incorrect" }, 401);
  if (acc.lock && acc.lock > Date.now()) {
    return json({ error: "Trop d'essais. Réessaie dans quelques minutes." }, 429);
  }

  const good = timingSafeEqual(hashOf(secret, Buffer.from(acc.salt, "hex")), Buffer.from(acc.hash, "hex"));
  if (!good) {
    acc.fails = (acc.fails || 0) + 1;
    if (acc.fails >= 5) { acc.lock = Date.now() + 15 * 60 * 1000; acc.fails = 0; }
    await store.setJSON(k, acc);
    return json({ error: "Pseudo ou code secret incorrect" }, 401);
  }
  if (acc.fails || acc.lock) { acc.fails = 0; acc.lock = 0; await store.setJSON(k, acc); }

  if (b.action === "login") return json({ ok: true, name: acc.name, data: acc.data });

  if (b.action === "save") {
    const d = JSON.stringify(b.data ?? null);
    if (d.length > MAX_SAVE) return json({ error: "Sauvegarde trop volumineuse" }, 413);
    acc.data = b.data ?? null;
    if (pidOf(b.data)) acc.pid = pidOf(b.data); // lie le classement à ce compte
    acc.t = Date.now();
    await store.setJSON(k, acc);
    return json({ ok: true });
  }
  return json({ error: "Action inconnue" }, 400);
};
