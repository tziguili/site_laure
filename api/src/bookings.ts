// Logique métier des réservations, partagée entre le site public et l'admin.
import { config, type Env } from "./env";
import {
  adminMoveEmail,
  adminNotificationEmail,
  bookingMovedEmail,
  bookingCancelledEmail,
  bookingConfirmedEmail,
  classCancelledEmail,
  sendEmail,
  type BookingInfo,
} from "./email";
import { createCheckoutSession, expireCheckoutSession, refund } from "./stripe";
import { HttpError, addMinutes, euros, formatClassDate, nowIso, randomToken } from "./util";

export type Payment = "online" | "on_site" | "card";
/** Tarif découverte demandé en ligne : premier cours, ou parrainage d'une personne qui vient pour la première fois. */
export type Discount = "first" | "referral";

export interface ClassRow {
  id: number;
  starts_at: string;
  duration_min: number;
  title: string;
  location: string;
  capacity: number;
  cancelled: number;
  kind: "cours" | "atelier";
  visio: number;
  meeting_url: string | null;
  description: string;
  price_cents: number | null;
}

export interface BookingRow {
  id: number;
  class_id: number;
  name: string;
  email: string;
  phone: string | null;
  payment: Payment;
  amount_cents: number;
  status: "pending" | "confirmed" | "cancelled";
  paid: number;
  card_id: number | null;
  token: string;
  stripe_session_id: string | null;
  payment_intent: string | null;
  expires_at: string | null;
  created_at: string;
  cancelled_at: string | null;
  discount: Discount | null;
  referral_name: string | null;
  referral_email: string | null;
}

/** Une réservation occupe une place si elle est confirmée, ou en attente de paiement non expirée. */
export const ACTIVE_BOOKING = `(status = 'confirmed' OR (status = 'pending' AND expires_at > ?))`;

export async function getClass(db: D1Database, id: number): Promise<ClassRow | null> {
  return db.prepare("SELECT * FROM classes WHERE id = ?").bind(id).first<ClassRow>();
}

export async function placesTaken(db: D1Database, classId: number, now = nowIso()): Promise<number> {
  const r = await db
    .prepare(`SELECT COUNT(*) AS n FROM bookings WHERE class_id = ? AND ${ACTIVE_BOOKING}`)
    .bind(classId, now)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

async function isFirstClass(db: D1Database, email: string): Promise<boolean> {
  const r = await db
    .prepare("SELECT COUNT(*) AS n FROM bookings WHERE email = ? AND status = 'confirmed'")
    .bind(email)
    .first<{ n: number }>();
  return (r?.n ?? 0) === 0;
}

export async function bookingInfo(db: D1Database, bookingId: number): Promise<(BookingInfo & BookingRow & { kind: string }) | null> {
  return db
    .prepare(
      `SELECT b.*, c.starts_at, c.title, c.location, c.kind, c.visio, c.meeting_url, cards.credits_left
       FROM bookings b JOIN classes c ON c.id = b.class_id
       LEFT JOIN cards ON cards.id = b.card_id
       WHERE b.id = ?`,
    )
    .bind(bookingId)
    .first();
}

/**
 * Tarif parrainage : la personne parrainée doit avoir réservé ET payé ce même cours,
 * ce doit être son premier cours, et elle ne peut être parrainée qu'une fois.
 */
async function checkReferral(db: D1Database, cls: ClassRow, sponsorEmail: string, friendEmail: string, now: string) {
  if (!friendEmail) throw new HttpError(400, "Indiquez l'adresse email de la personne que vous parrainez.");
  if (friendEmail === sponsorEmail) throw new HttpError(400, "Indiquez l'adresse email de la personne parrainée, pas la vôtre.");
  const friend = await db
    .prepare("SELECT name FROM bookings WHERE class_id = ? AND email = ? AND status = 'confirmed' LIMIT 1")
    .bind(cls.id, friendEmail)
    .first<{ name: string }>();
  if (!friend)
    throw new HttpError(
      409,
      "Pour le tarif parrainage, la personne que vous parrainez doit d'abord réserver et régler sa place pour ce même cours (en cochant « C'est mon premier cours »). Réservez ensuite la vôtre avec son adresse email.",
    );
  const before = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM bookings b JOIN classes c ON c.id = b.class_id
       WHERE b.email = ? AND b.status = 'confirmed' AND c.starts_at < ?`,
    )
    .bind(friendEmail, cls.starts_at)
    .first<{ n: number }>();
  if ((before?.n ?? 0) > 0)
    throw new HttpError(409, "Le tarif parrainage s'applique lorsque la personne parrainée vient pour la première fois : elle a déjà suivi un cours.");
  const used = await db
    .prepare(`SELECT id FROM bookings WHERE referral_email = ? AND discount = 'referral' AND ${ACTIVE_BOOKING} LIMIT 1`)
    .bind(friendEmail, now)
    .first();
  if (used) throw new HttpError(409, "Cette personne a déjà été parrainée.");
  return { name: friend.name, email: friendEmail };
}

export interface NewBooking {
  classId: number;
  name: string;
  email: string;
  phone: string;
  payment: Payment;
  /** Paiement en ligne : tarif découverte coché par le client (sinon plein tarif). */
  discount?: Discount | null;
  /** Email de la personne parrainée (obligatoire si discount = "referral"). */
  referralEmail?: string;
  /** Ajout manuel par Laure : ignore la limite de places et le délai. */
  byAdmin?: boolean;
  /** Adresse du site pour les retours Stripe (par défaut SITE_URL). */
  siteUrl?: string;
}

export interface BookingResult {
  id: number;
  status: "pending" | "confirmed";
  checkoutUrl?: string;
  amountCents: number;
  creditsLeft?: number;
}

export async function createBooking(env: Env, ctx: ExecutionContext, input: NewBooking): Promise<BookingResult> {
  const cfg = config(env);
  const db = env.DB;
  const now = nowIso();

  const cls = await getClass(db, input.classId);
  if (!cls || cls.cancelled) throw new HttpError(404, "Ce cours n'existe pas ou a été annulé.");
  if (!input.byAdmin && cls.starts_at <= now) throw new HttpError(409, "Ce cours a déjà commencé.");

  const dup = await db
    .prepare(`SELECT id FROM bookings WHERE class_id = ? AND email = ? AND ${ACTIVE_BOOKING}`)
    .bind(cls.id, input.email, now)
    .first();
  if (dup) throw new HttpError(409, "Vous avez déjà une réservation pour ce cours avec cette adresse email.");

  // Ateliers : tarif propre, sans tarif découverte ni carte 3 cours.
  const atelier = cls.kind === "atelier";
  if (atelier && input.payment === "card")
    throw new HttpError(409, "Les ateliers ne sont pas inclus dans la carte 3 cours : choisissez le paiement en ligne.");
  if (atelier && input.discount && !input.byAdmin)
    throw new HttpError(409, "Le tarif découverte et parrainage ne s'applique pas aux ateliers. Décochez la case pour continuer.");

  // Montant dû
  let amount = 0;
  // En ligne : tarif du cours, sauf si le client coche « premier cours » (vérifié) ou « je parraine » (vérifié).
  const discount = input.payment === "online" && !atelier ? input.discount ?? null : null;
  if (discount === "first" && !(await isFirstClass(db, input.email)))
    throw new HttpError(
      409,
      "Le tarif découverte s'applique au premier cours : un cours a déjà été réservé avec cette adresse email. Décochez « C'est mon premier cours » pour continuer.",
    );
  const referral = discount === "referral" ? await checkReferral(db, cls, input.email, input.referralEmail ?? "", now) : null;
  if (input.payment === "online") amount = discount ? cfg.priceDiscovery : cls.price_cents ?? cfg.priceOnline;
  else if (input.payment === "on_site")
    amount = cls.price_cents ?? (!atelier && (await isFirstClass(db, input.email)) ? cfg.priceDiscovery : cfg.priceOnSite);
  // Cours gratuit : rien à payer en ligne, la réservation est confirmée tout de suite.
  const free = input.payment === "online" && amount === 0;

  // Carte : on débite un crédit d'abord (atomique), on le rendra si le cours est complet.
  let cardId: number | null = null;
  let creditsLeft: number | undefined;
  if (input.payment === "card") {
    const card = await db
      .prepare(
        `UPDATE cards SET credits_left = credits_left - 1
         WHERE id = (SELECT id FROM cards WHERE email = ?1 AND status = 'active' AND credits_left > 0
                       AND (CASE WHEN expires_at IS NOT NULL THEN expires_at > ?3 ELSE created_at >= ?2 END)
                     ORDER BY COALESCE(expires_at, created_at), id LIMIT 1)
           AND credits_left > 0
         RETURNING id, credits_left`,
      )
      .bind(input.email, new Date(Date.now() - cfg.cardValidityDays * 86_400_000).toISOString(), now)
      .first<{ id: number; credits_left: number }>();
    if (!card) throw new HttpError(402, "Aucune carte valide avec des cours restants n'est associée à cette adresse email (une carte 3 cours est valable 2 mois, une carte cadeau 6 mois).");
    cardId = card.id;
    creditsLeft = card.credits_left;
  }

  const needsCheckout = input.payment === "online" && !free;
  const status = needsCheckout ? "pending" : "confirmed";
  const expiresAt = needsCheckout ? addMinutes(now, cfg.holdMinutes) : null;
  const token = randomToken();

  // Insertion conditionnelle : échoue (0 ligne) si le cours est complet. Une seule requête = pas de surréservation.
  const capacityGuard = input.byAdmin
    ? "1"
    : `(SELECT capacity FROM classes WHERE id = ?1) > (SELECT COUNT(*) FROM bookings WHERE class_id = ?1 AND ${ACTIVE_BOOKING.replace("?", "?12")})`;
  const inserted = await db
    .prepare(
      `INSERT INTO bookings (class_id, name, email, phone, payment, amount_cents, status, paid, card_id, token, expires_at, created_at, discount, referral_name, referral_email)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15
       WHERE ${capacityGuard}
       RETURNING id`,
    )
    .bind(cls.id, input.name, input.email, input.phone || null, input.payment, amount, status, input.payment === "card" || free ? 1 : 0, cardId, token, expiresAt, now, discount, referral?.name ?? null, referral?.email ?? null)
    .first<{ id: number }>();

  if (!inserted) {
    if (cardId) await db.prepare("UPDATE cards SET credits_left = credits_left + 1 WHERE id = ?").bind(cardId).run();
    throw new HttpError(409, "Désolée, ce cours est complet.");
  }

  if (needsCheckout) {
    try {
      const session = await createCheckoutSession(
        env,
        {
          name: `${cls.title} — ${formatClassDate(cls.starts_at)}`,
          description: cls.visio ? "Cours en visio — lien de connexion envoyé par email" : cls.location,
          amountCents: amount,
          email: input.email,
          metadata: { kind: "booking", booking_id: String(inserted.id) },
          successUrl: `${input.siteUrl ?? env.SITE_URL}/merci.html?session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${input.siteUrl ?? env.SITE_URL}/reserver.html?paiement=annule`,
          expiresInMinutes: cfg.holdMinutes - 1,
        },
        `booking-${inserted.id}`,
      );
      await db.prepare("UPDATE bookings SET stripe_session_id = ? WHERE id = ?").bind(session.id, inserted.id).run();
      return { id: inserted.id, status: "pending", checkoutUrl: session.url, amountCents: amount };
    } catch (err) {
      await db.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ?").bind(nowIso(), inserted.id).run();
      throw err;
    }
  }

  ctx.waitUntil(notifyConfirmed(env, inserted.id));
  return { id: inserted.id, status: "confirmed", amountCents: amount, creditsLeft };
}

/** Emails envoyés quand une réservation devient confirmée. */
export async function notifyConfirmed(env: Env, bookingId: number): Promise<void> {
  const b = await bookingInfo(env.DB, bookingId);
  if (!b) return;
  const cfg = config(env);
  await sendEmail(env, bookingConfirmedEmail(env, b, cfg.cancelHours));
  if (env.ADMIN_EMAIL) {
    const cls = await getClass(env.DB, b.class_id);
    const left = cls ? cls.capacity - (await placesTaken(env.DB, cls.id)) : 0;
    await sendEmail(env, adminNotificationEmail(env, b, left));
  }
}

export type CancelReason = "customer" | "admin" | "class";

/**
 * Annule une réservation : libère la place, rembourse le paiement en ligne,
 * rend le crédit de carte. Renvoie la phrase expliquant le remboursement.
 */
export async function cancelBooking(env: Env, bookingId: number, reason: CancelReason, notify = true): Promise<string> {
  const db = env.DB;
  const b = await bookingInfo(db, bookingId);
  if (!b) throw new HttpError(404, "Réservation introuvable.");

  const res = await db
    .prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status IN ('pending', 'confirmed')")
    .bind(nowIso(), bookingId)
    .run();
  if (!res.meta.changes) return ""; // déjà annulée

  let note = "";
  if (b.status === "pending" && b.stripe_session_id) {
    await expireCheckoutSession(env, b.stripe_session_id);
  }
  if (b.payment === "card" && b.card_id) {
    const card = await db
      .prepare("UPDATE cards SET credits_left = MIN(credits_total, credits_left + 1) WHERE id = ? RETURNING credits_left")
      .bind(b.card_id)
      .first<{ credits_left: number }>();
    note = `Le cours a été recrédité sur votre carte (il vous reste ${card?.credits_left ?? "?"} cours).`;
  }
  if (b.payment === "online" && b.status === "confirmed" && b.payment_intent) {
    try {
      await refund(env, b.payment_intent, `annulation (${reason})`);
      note = `Vous allez être remboursé·e de ${euros(b.amount_cents)} sur votre moyen de paiement (sous 5 à 10 jours).`;
    } catch (err) {
      console.error("Refund failed for booking", bookingId, err);
      note = "Laure va procéder à votre remboursement très prochainement.";
    }
  }

  if (notify && b.status === "confirmed") {
    await sendEmail(env, reason === "class" ? classCancelledEmail(b, note) : bookingCancelledEmail(b, note));
  }
  return note;
}

/** Le client peut-il encore annuler lui-même ? */
export function cancelDeadline(env: Env, startsAt: string): string {
  return new Date(new Date(startsAt).getTime() - config(env).cancelHours * 3_600_000).toISOString();
}

/**
 * Report d'une réservation confirmée sur un autre cours (même paiement, même lien de gestion).
 * Une seule requête conditionnelle : le report échoue si le nouveau cours est complet, annulé ou passé.
 */
export async function moveBooking(env: Env, ctx: ExecutionContext, bookingId: number, newClassId: number): Promise<void> {
  const db = env.DB;
  const now = nowIso();
  const b = await bookingInfo(db, bookingId);
  if (!b || b.status !== "confirmed") throw new HttpError(409, "Seule une réservation confirmée peut être reportée.");
  if (b.class_id === newClassId) throw new HttpError(409, "Vous êtes déjà inscrit·e à ce cours.");
  const target = await getClass(db, newClassId);
  if (!target || target.cancelled || target.starts_at <= now) throw new HttpError(404, "Ce cours n'est plus disponible.");
  // Même paiement conservé : report seulement vers un cours de même type et de même tarif (pas de cours → atelier).
  const source = await getClass(db, b.class_id);
  if (source && (source.kind !== target.kind || source.price_cents !== target.price_cents))
    throw new HttpError(409, "Le report n'est possible que vers un cours de même type et de même tarif. Pour un atelier, annulez puis réservez-le directement.");
  const dup = await db
    .prepare(`SELECT id FROM bookings WHERE class_id = ? AND email = ? AND ${ACTIVE_BOOKING}`)
    .bind(newClassId, b.email, now)
    .first();
  if (dup) throw new HttpError(409, "Vous avez déjà une réservation pour ce cours.");
  const res = await db
    .prepare(
      `UPDATE bookings SET class_id = ?1, moved_from_class_id = class_id, moved_at = ?2, review_sent_at = NULL
       WHERE id = ?3 AND status = 'confirmed'
         AND (SELECT capacity FROM classes WHERE id = ?1 AND cancelled = 0 AND starts_at > ?2)
             > (SELECT COUNT(*) FROM bookings WHERE class_id = ?1 AND (status = 'confirmed' OR (status = 'pending' AND expires_at > ?2)))`,
    )
    .bind(newClassId, now, bookingId)
    .run();
  if (!res.meta.changes) throw new HttpError(409, "Désolée, ce cours vient d'être complet. Choisissez-en un autre.");
  const moved = await bookingInfo(db, bookingId);
  if (moved) {
    ctx.waitUntil(
      (async () => {
        await sendEmail(env, bookingMovedEmail(env, moved, b.starts_at, config(env).cancelHours));
        if (env.ADMIN_EMAIL) await sendEmail(env, adminMoveEmail(env, moved, b.starts_at));
      })(),
    );
  }
}
