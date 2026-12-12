// Page Réserver : calendrier des cours collectifs, réservation, carte 3 cours,
// demande de cours particulier / yoga en entreprise.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const params = new URLSearchParams(location.search);
  if (params.get("paiement") === "annule") $("#notice").hidden = false;

  const form = $("#booking-form");
  const msg = $("#booking-msg");
  let selected = null;
  let prices = null;

  // Tarif découverte / parrainage : deux cases exclusives, seulement pour le paiement en ligne.
  const discountBox = $("#discount");
  const referralField = $("#referral-field");
  function syncDiscount(e) {
    const online = form.payment.value === "online";
    const atelier = selected && selected.kind === "atelier";
    const base = selected ? selected.price : prices ? prices.online : 0;
    // Ateliers : prix propre, sans tarif découverte ; cours gratuit : pas de réduction
    discountBox.hidden = !online || atelier || base === 0;
    const boxes = [...form.querySelectorAll('input[name="discount"]')];
    if (e && e.target.name === "discount" && e.target.checked) boxes.forEach((b) => { if (b !== e.target) b.checked = false; });
    const chosen = online && !discountBox.hidden ? boxes.find((b) => b.checked) : null;
    referralField.hidden = !(chosen && chosen.value === "referral");
    form.referral_email.required = !referralField.hidden;
    if (prices)
      $("#price-online").innerHTML = chosen
        ? `<s>${esc(fmt.euros(base))}</s> <b class="price-now">${esc(fmt.euros(prices.discovery))}</b> · tarif ${chosen.value === "referral" ? "parrainage" : "découverte"}`
        : base === 0 ? "Gratuit" : esc(fmt.euros(base));
  }
  form.addEventListener("change", syncDiscount);
  if (params.get("premier")) form.querySelector('input[name="discount"][value="first"]').checked = true;
  syncDiscount();

  function showMsg(el, html, kind) {
    el.innerHTML = html;
    el.className = `form-msg form-msg--${kind}`;
    el.hidden = false;
  }

  function applyPrices(d) {
    const p = d.prices;
    prices = p;
    $("#price-online").textContent = fmt.euros(p.online);
    document.querySelectorAll("[data-discovery-price]").forEach((el) => (el.textContent = fmt.euros(p.discovery)));
    if (p.card_validity_days) $("#card-validity").textContent = p.card_validity_days % 30 === 0 ? `${p.card_validity_days / 30} mois` : `${p.card_validity_days} jours`;
    syncDiscount();
    $("#card-price").textContent = fmt.euros(p.card);
    if ($("#gift-price-card")) $("#gift-price-card").textContent = fmt.euros(p.card);
    document.querySelectorAll("[data-card-credits]").forEach((el) => (el.textContent = p.card_credits));
    $("#cancel-hours").textContent = d.cancel_hours;
  }

  function select(cls) {
    selected = cls;
    $("#selected-class").textContent = `${cls.title} — ${fmt.day(cls.starts_at)}, ${fmt.range(cls.starts_at, cls.duration_min)}`;
    const addr = $("#selected-address");
    addr.textContent = cls.visio ? "En visio : le lien de connexion vous est envoyé par email." : LycCalendar.addressOf(cls.location);
    addr.hidden = false;
    const tags = $("#selected-tags");
    tags.innerHTML = (cls.kind === "atelier" ? '<span class="pill pill--atelier">Atelier</span>' : "") + (cls.visio ? '<span class="pill pill--visio">En visio</span>' : "");
    tags.hidden = !tags.innerHTML;
    const desc = $("#selected-desc");
    desc.textContent = cls.description || "";
    desc.hidden = !cls.description;
    // Ateliers et cours gratuits : pas de carte 3 cours, paiement en ligne (ou inscription gratuite)
    const cardOpt = form.querySelector('input[name="payment"][value="card"]');
    const noCard = cls.kind === "atelier" || cls.price === 0;
    cardOpt.closest("label").hidden = noCard;
    if (noCard) form.querySelector('input[name="payment"][value="online"]').checked = true;
    form.querySelector('input[name="payment"][value="online"]').nextElementSibling.querySelector("b").textContent = cls.price === 0 ? "Inscription gratuite" : "Payer en ligne";
    syncDiscount();
    msg.hidden = true;
    form.hidden = false;
    if (window.matchMedia("(max-width: 880px)").matches) $("#booking-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const calendar = LycCalendar($("#calendar"), {
    limit: 3, // retours cliente 6 : n'afficher que les 3 prochains cours (bouton pour voir les autres)
    onSelect: (cls, data) => { applyPrices(data); select(cls); },
  });
  // Prix affichés dès le premier chargement + lien direct depuis le planning (reserver.html?cours=ID)
  api("/classes").then((d) => {
    applyPrices(d);
    const id = Number(params.get("cours"));
    const cls = id && d.classes.find((c) => c.id === id && c.places_left > 0);
    if (cls) { calendar.focus(cls.id, cls.starts_at); select(cls); }
  }).catch(() => {});

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    btn.textContent = "Un instant…";
    try {
      const res = await api("/bookings", {
        method: "POST",
        body: {
          class_id: selected.id,
          name: fd.get("name"),
          email: fd.get("email"),
          phone: fd.get("phone"),
          payment: fd.get("payment"),
          discount: fd.get("payment") === "online" ? fd.get("discount") || undefined : undefined,
          referral_email: fd.get("referral_email") || undefined,
          hp_check: fd.get("hp_check"),
        },
      });
      if (res.checkoutUrl) { location.href = res.checkoutUrl; return; }
      form.hidden = true;
      showMsg(
        msg,
        `<h3>C'est réservé !</h3><p>Rendez-vous ${esc(fmt.day(selected.starts_at))}, ${esc(fmt.range(selected.starts_at, selected.duration_min))}, ${selected.visio ? "en visio" : esc(LycCalendar.addressOf(selected.location))}.${res.creditsLeft != null ? ` 1 cours a été décompté de votre carte (il vous en reste ${res.creditsLeft}).` : ""}</p><p>Un email de confirmation vient de vous être envoyé à <b>${esc(fd.get("email"))}</b>.</p>`,
        "ok",
      );
      calendar.reload();
    } catch (err) {
      const noCard = err.status === 402;
      showMsg(msg, esc(err.message) + (noCard ? ` <a href="#carte">Acheter une carte 3 cours</a> ou choisissez « Payer en ligne ».` : ""), "error");
      if (err.status === 409) calendar.reload();
    } finally {
      btn.disabled = false;
      btn.textContent = "Confirmer la réservation";
    }
  });

  // Carte cadeau
  const giftForm = $("#gift-form");
  if (giftForm) {
    giftForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!giftForm.reportValidity()) return;
      const fd = new FormData(giftForm);
      const btn = giftForm.querySelector("button[type=submit]");
      const out = $("#gift-msg");
      btn.disabled = true;
      btn.textContent = "Un instant…";
      try {
        const res = await api("/gifts", { method: "POST", body: Object.fromEntries(fd) });
        location.href = res.checkoutUrl;
      } catch (err) {
        showMsg(out, esc(err.message), "error");
        btn.disabled = false;
        btn.textContent = "Offrir la carte cadeau";
      }
    });
  }

  // Achat de la carte 3 cours
  const cardForm = $("#card-form");
  cardForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!cardForm.reportValidity()) return;
    const fd = new FormData(cardForm);
    const btn = cardForm.querySelector("button[type=submit]");
    btn.disabled = true;
    btn.textContent = "Un instant…";
    try {
      const res = await api("/cards", { method: "POST", body: { name: fd.get("name"), email: fd.get("email"), hp_check: fd.get("hp_check") } });
      location.href = res.checkoutUrl;
    } catch (err) {
      showMsg($("#card-msg"), esc(err.message), "error");
      btn.disabled = false;
      btn.textContent = "Acheter la carte";
    }
  });

  // Demande : cours particulier / yoga en entreprise
  const reqForm = $("#request-form");
  const syncKind = () => {
    const ent = reqForm.kind.value === "entreprise";
    reqForm.classList.toggle("is-entreprise", ent);
    reqForm.querySelectorAll(".only-entreprise").forEach((el) => (el.hidden = !ent));
    reqForm.company.required = ent;
  };
  if (params.get("demande") === "entreprise") reqForm.querySelector('input[value="entreprise"]').checked = true;
  reqForm.addEventListener("change", (e) => { if (e.target.name === "kind") syncKind(); });
  syncKind();
  reqForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!reqForm.reportValidity()) return;
    const btn = reqForm.querySelector("button[type=submit]");
    const out = $("#request-msg");
    btn.disabled = true;
    btn.textContent = "Envoi…";
    try {
      await api("/contact", { method: "POST", body: Object.fromEntries(new FormData(reqForm)) });
      reqForm.hidden = true;
      showMsg(out, "<h3>Merci !</h3><p>Votre demande est bien partie. Je vous recontacte très rapidement ; un email de confirmation vient de vous être envoyé.</p>", "ok");
    } catch (err) {
      showMsg(out, esc(err.message), "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Envoyer ma demande";
    }
  });
})();
