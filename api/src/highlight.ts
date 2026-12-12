// Encart « À découvrir » de l'accueil : réglé par Laure dans l'admin (texte, cours mis en avant, photo de fond).
import type { Env } from "./env";
import { readPhoto, photoResponse } from "./venues";
import { HttpError, cleanText, json, nowIso, readJson } from "./util";

interface HighlightRow {
  enabled: number;
  class_id: number | null;
  eyebrow: string;
  title: string;
  text: string;
  button_label: string;
  link_url: string;
  photo_at: string | null;
}

const COLS = "enabled, class_id, eyebrow, title, text, button_label, link_url, photo_at";

async function row(env: Env): Promise<HighlightRow> {
  const r = await env.DB.prepare(`SELECT ${COLS} FROM highlight WHERE id = 1`).first<HighlightRow>();
  return r ?? { enabled: 0, class_id: null, eyebrow: "", title: "", text: "", button_label: "", link_url: "", photo_at: null };
}

const photoUrl = (h: HighlightRow, base: string) =>
  h.photo_at ? `${base}/api/highlight/photo?v=${encodeURIComponent(h.photo_at)}` : null;

/** GET /api/highlight — encart public (null si masqué, ou si le cours choisi est passé/annulé). */
export async function getHighlight(req: Request, env: Env): Promise<Response> {
  const h = await row(env);
  const base = new URL(req.url).origin;
  let cls: Record<string, unknown> | null = null;
  if (h.class_id) {
    cls = await env.DB.prepare(
      "SELECT id, starts_at, duration_min, title, location, kind, visio FROM classes WHERE id = ? AND cancelled = 0 AND starts_at > ?",
    )
      .bind(h.class_id, nowIso())
      .first();
  }
  const visible = !!h.enabled && (!h.class_id || !!cls) && !!(h.title || cls);
  return json(
    {
      highlight: visible
        ? {
            eyebrow: h.eyebrow || "À découvrir",
            title: h.title || (cls?.title as string),
            text: h.text,
            button_label: h.button_label || (cls ? "Réserver" : "En savoir plus"),
            link_url: cls ? `reserver.html?cours=${cls.id}#collectifs` : h.link_url,
            class: cls,
            photo_url: photoUrl(h, base),
          }
        : null,
    },
    200,
    { "cache-control": "public, max-age=60" },
  );
}

/** GET /api/highlight/photo */
export async function getHighlightPhoto(env: Env): Promise<Response> {
  const r = await env.DB.prepare("SELECT photo_type AS type, photo_data AS data FROM highlight WHERE id = 1 AND photo_data IS NOT NULL")
    .first<{ type: string; data: ArrayBuffer | number[] }>();
  if (!r) throw new HttpError(404, "Photo introuvable.");
  return photoResponse(r);
}

/** GET /api/admin/highlight */
export async function adminGetHighlight(req: Request, env: Env): Promise<Response> {
  const h = await row(env);
  return json({ highlight: { ...h, enabled: !!h.enabled, photo_url: photoUrl(h, new URL(req.url).origin) } });
}

/** Lien du bouton : page du site (relative) ou adresse https. */
function cleanLink(v: unknown): string {
  const s = cleanText(v, "lien du bouton", 500, false);
  if (!s) return "";
  if (/^https:\/\//i.test(s)) {
    try {
      return new URL(s).toString();
    } catch {
      /* invalide */
    }
  } else if (/^[\w-]+\.html([?#][^\s"'<>]*)?$/.test(s)) return s;
  throw new HttpError(400, "Lien du bouton invalide : une page du site (ex. cours.html) ou une adresse commençant par https://");
}

/** PUT /api/admin/highlight — { enabled, class_id, eyebrow, title, text, button_label, link_url } */
export async function putHighlight(req: Request, env: Env): Promise<Response> {
  const b = await readJson(req);
  const enabled = b.enabled ? 1 : 0;
  const classId = b.class_id ? Number(b.class_id) : null;
  if (classId !== null && !Number.isInteger(classId)) throw new HttpError(400, "Cours invalide.");
  const title = cleanText(b.title, "titre", 100, false);
  const text = String(b.text ?? "").trim().replace(/\r\n/g, "\n").slice(0, 400);
  const link = classId ? "" : cleanLink(b.link_url);
  if (enabled && !classId && !title) throw new HttpError(400, "Pour une annonce libre, indiquez au moins un titre.");
  if (classId) {
    const exists = await env.DB.prepare("SELECT 1 FROM classes WHERE id = ?").bind(classId).first();
    if (!exists) throw new HttpError(404, "Cours introuvable.");
  }
  await env.DB.prepare(
    `UPDATE highlight SET enabled = ?, class_id = ?, eyebrow = ?, title = ?, text = ?, button_label = ?, link_url = ?, updated_at = ? WHERE id = 1`,
  )
    .bind(enabled, classId, cleanText(b.eyebrow, "petit titre", 40, false), title, text, cleanText(b.button_label, "texte du bouton", 40, false), link, nowIso())
    .run();
  return json({ ok: true });
}

/** PUT /api/admin/highlight/photo — corps = l'image (redimensionnée par l'admin). */
export async function putHighlightPhoto(req: Request, env: Env): Promise<Response> {
  const { type, data } = await readPhoto(req);
  await env.DB.prepare("UPDATE highlight SET photo_type = ?, photo_data = ?, photo_at = ? WHERE id = 1").bind(type, data, nowIso()).run();
  return json({ ok: true });
}

/** DELETE /api/admin/highlight/photo */
export async function deleteHighlightPhoto(env: Env): Promise<Response> {
  await env.DB.prepare("UPDATE highlight SET photo_type = NULL, photo_data = NULL, photo_at = NULL WHERE id = 1").run();
  return json({ ok: true });
}
