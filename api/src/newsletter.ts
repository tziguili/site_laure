// Newsletter : inscription depuis le pied de page, désinscription par lien, liste pour Laure (admin).
// Les envois eux-mêmes se font hors du site (copie des adresses ou export CSV depuis l'admin).
import { newsletterWelcomeEmail, sendEmail } from "./email";
import type { Env } from "./env";
import { HttpError, cleanEmail, cleanInt, json, nowIso, randomToken, readJson } from "./util";

/** POST /api/newsletter — { email, hp_check } */
export async function subscribe(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const b = await readJson(req);
  // Champ piège invisible : rempli = robot. On répond « ok » sans rien enregistrer.
  if (b.hp_check) return json({ ok: true });
  const email = cleanEmail(b.email);
  const token = randomToken();
  const inserted = await env.DB.prepare(
    "INSERT INTO newsletter_subscribers (email, token, created_at) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING RETURNING id",
  )
    .bind(email, token, nowIso())
    .first();
  if (!inserted) return json({ ok: true, already: true });
  ctx.waitUntil(sendEmail(env, newsletterWelcomeEmail(env, email, token)));
  return json({ ok: true });
}

/** POST /api/newsletter/unsubscribe — { token } */
export async function unsubscribe(req: Request, env: Env): Promise<Response> {
  const b = await readJson(req);
  const token = String(b.token ?? "");
  if (!token || token.length > 100) throw new HttpError(400, "Lien invalide.");
  const r = await env.DB.prepare("DELETE FROM newsletter_subscribers WHERE token = ? RETURNING email").bind(token).first<{ email: string }>();
  if (!r) throw new HttpError(404, "Cette adresse n'est plus inscrite (ou le lien est incomplet).");
  return json({ ok: true, email: r.email });
}

/** GET /api/admin/newsletter */
export async function adminList(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare("SELECT id, email, created_at FROM newsletter_subscribers ORDER BY created_at DESC").all();
  return json({ subscribers: results });
}

/** DELETE /api/admin/newsletter/:id */
export async function adminRemove(env: Env, id: number): Promise<Response> {
  await env.DB.prepare("DELETE FROM newsletter_subscribers WHERE id = ?").bind(cleanInt(id, "id", 1, 1e12)).run();
  return json({ ok: true });
}
