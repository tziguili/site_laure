// Espace Laure : planning, inscrits, création de cours, cartes.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const KEY = "lyc-admin-token";
  const store = {
    get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
    set: (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch {} },
  };
  let token = store.get();

  const call = async (path, opts = {}) => {
    try {
      return await api(path, { ...opts, token });
    } catch (err) {
      if (err.status === 401) logout();
      throw err;
    }
  };

  const toast = (text, kind = "ok") => {
    const t = $("#toast");
    t.textContent = text;
    t.className = `toast toast--${kind}`;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (t.hidden = true), 4000);
  };

  // ---------- Connexion ----------
  function logout() {
    token = null;
    store.set(null);
    $("#app").hidden = true;
    $("#login").hidden = false;
  }

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#login-error");
    err.hidden = true;
    try {
      const r = await api("/admin/login", { method: "POST", body: { password: new FormData(e.target).get("password") } });
      token = r.token;
      store.set(token);
      start();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });
  $("#logout").addEventListener("click", logout);

  // ---------- Planning ----------
  const payLabel = (b) =>
    (b.payment === "online" ? `En ligne · ${fmt.euros(b.amount_cents)}` : b.payment === "card" ? "Carte" : `Sur place · ${fmt.euros(b.amount_cents)}`) +
    (b.discount === "first" ? ' <span class="tag">1er cours</span>' : b.discount === "referral" ? ` <span class="tag">parraine ${esc(b.referral_name || "")}</span>` : "");

  function classHtml(c) {
    const confirmed = c.bookings.filter((b) => b.status === "confirmed");
    const pending = c.bookings.filter((b) => b.status === "pending");
    const past = new Date(c.starts_at) < new Date();
    const rows = c.bookings
      .map(
        (b) => `<tr>
          <td><b>${esc(b.name)}</b>${b.status === "pending" ? ' <span class="tag">paiement en cours</span>' : ""}</td>
          <td><a href="mailto:${esc(b.email)}">${esc(b.email)}</a>${b.phone ? `<br><a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>` : ""}</td>
          <td>${payLabel(b)}</td>
          <td>${b.payment === "on_site" ? `<label class="check"><input type="checkbox" data-paid="${b.id}" ${b.paid ? "checked" : ""}> payé</label>` : b.paid ? "✓ payé" : ""}</td>
          <td><button class="link-btn" data-cancel-booking="${b.id}" data-name="${esc(b.name)}">Annuler</button></td>
        </tr>`,
      )
      .join("");
    const tags =
      (c.kind === "atelier" ? '<span class="tag tag--atelier">Atelier</span> ' : "") +
      (c.visio ? `<span class="tag tag--visio">Visio</span>${c.meeting_url ? "" : ' <span class="tag tag--warn">lien visio à ajouter</span>'} ` : "") +
      (c.price_cents != null ? `<span class="tag">${c.price_cents ? fmt.euros(c.price_cents) : "gratuit"}</span>` : "");
    return `<article class="admin-class${c.cancelled ? " is-cancelled" : ""}${past ? " is-past" : ""}">
      <header>
        <div>
          <h3>${esc(fmt.day(c.starts_at))} · ${esc(fmt.time(c.starts_at))}</h3>
          <p>${tags}${esc(c.title)} · ${esc(c.duration_min)} min · ${esc(c.visio ? "En visio" : c.location)}</p>
          ${c.description ? `<p class="admin-desc">${esc(c.description)}</p>` : ""}
        </div>
        <div class="admin-class-count">${c.cancelled ? "Annulé" : `<b>${confirmed.length}</b> / ${c.capacity}${pending.length ? ` <small>(+${pending.length} en paiement)</small>` : ""}`}</div>
      </header>
      ${
        c.cancelled
          ? ""
          : `${rows ? `<div class="table-wrap"><table>${rows}</table></div>` : `<p class="muted">Personne d'inscrit pour l'instant.</p>`}
      <details class="admin-tools">
        <summary>Ajouter une personne · modifier le cours · annuler</summary>
        <form class="inline-form" data-add-booking="${c.id}">
          <input name="name" placeholder="Prénom et nom" required>
          <input name="email" type="email" placeholder="Email" required>
          <select name="payment"><option value="on_site">Sur place</option><option value="card">Carte</option></select>
          <button class="btn btn--small" type="submit">Ajouter</button>
        </form>
        <form class="form form-grid class-edit" data-edit-class="${c.id}">
          <label>Titre<input name="title" maxlength="80" value="${esc(c.title)}"></label>
          <label>Type<select name="kind"><option value="cours">Cours</option><option value="atelier"${c.kind === "atelier" ? " selected" : ""}>Atelier</option></select></label>
          <label>Format<select name="visio"><option value="0">Sur place</option><option value="1"${c.visio ? " selected" : ""}>En visio</option></select></label>
          <label><span>Prix en ligne (€) <small>(vide = ${esc(fmt.euros(defaultPrice))})</small></span><input name="price" type="number" min="0" max="1000" step="0.5" value="${c.price_cents != null ? c.price_cents / 100 : ""}"></label>
          <label>Places<input name="capacity" type="number" min="1" max="100" value="${c.capacity}"></label>
          <label class="span-2 only-place"${c.visio ? " hidden" : ""}>Lieu<input name="location" list="venue-options" maxlength="160" value="${esc(c.visio ? "" : c.location)}"></label>
          <label class="span-2 only-visio"${c.visio ? "" : " hidden"}>Lien visio <small>(envoyé par email aux inscrits dès qu'il est ajouté ou modifié)</small><input name="meeting_url" type="url" maxlength="500" value="${esc(c.meeting_url || "")}" placeholder="https://meet.google.com/…"></label>
          <label class="span-full">Description<textarea name="description" rows="2" maxlength="1000">${esc(c.description || "")}</textarea></label>
          <button class="btn btn--small btn--ghost" type="submit">Enregistrer les modifications</button>
        </form>
        <p class="danger-zone">
          ${c.bookings.length ? "" : `<button class="link-btn" data-delete-class="${c.id}">Supprimer ce cours</button> · `}
          <button class="link-btn danger" data-cancel-class="${c.id}" data-count="${c.bookings.length}">Annuler ce cours${c.bookings.length ? " et prévenir les inscrits" : ""}</button>
        </p>
      </details>`
      }
    </article>`;
  }

  let defaultPrice = 1700;
  let upcoming = []; // cours à venir (pour l'encart « À découvrir »)

  // Champs « lieu » / « lien visio » selon le format choisi
  const syncFormat = (form) => {
    const visio = form.visio && form.visio.value === "1";
    form.querySelectorAll(".only-visio").forEach((el) => (el.hidden = !visio));
    form.querySelectorAll(".only-place").forEach((el) => (el.hidden = visio));
  };
  document.addEventListener("change", (e) => { if (e.target.name === "visio" && e.target.form) syncFormat(e.target.form); });

  /** Corps commun création / modification d'un cours */
  const classBody = (fd) => ({
    title: fd.title,
    kind: fd.kind,
    visio: fd.visio === "1",
    price_cents: fd.price === "" || fd.price === undefined ? null : Math.round(Number(fd.price) * 100),
    location: fd.visio === "1" ? "" : fd.location,
    meeting_url: fd.visio === "1" ? fd.meeting_url : "",
    description: fd.description,
  });

  async function loadClasses() {
    const box = $("#classes");
    try {
      const r = await call("/admin/classes");
      $("#new-capacity").placeholder = r.default_capacity;
      defaultPrice = r.default_price || defaultPrice;
      document.querySelectorAll(".default-price").forEach((el) => (el.textContent = fmt.euros(defaultPrice)));
      upcoming = r.classes.filter((c) => !c.cancelled && new Date(c.starts_at) > new Date());
      fillHighlightClasses();
      box.innerHTML = r.classes.length ? r.classes.map(classHtml).join("") : `<p class="muted">Aucun cours programmé. Créez-en ci-dessous.</p>`;
    } catch (err) {
      box.innerHTML = `<p class="form-msg form-msg--error">${esc(err.message)}</p>`;
    }
  }

  const confirmAction = (button, question, action) => {
    // Double clic de confirmation, sans boîte de dialogue.
    if (button.dataset.armed) return action();
    button.dataset.armed = "1";
    const original = button.textContent;
    button.textContent = question;
    button.classList.add("armed");
    setTimeout(() => {
      delete button.dataset.armed;
      button.textContent = original;
      button.classList.remove("armed");
    }, 4000);
  };

  $("#classes").addEventListener("click", (e) => {
    const t = e.target;
    if (t.dataset.cancelBooking) {
      confirmAction(t, `Confirmer l'annulation de ${t.dataset.name} ?`, async () => {
        try {
          const r = await call(`/admin/bookings/${t.dataset.cancelBooking}/cancel`, { method: "POST" });
          toast(r.note ? `Annulé. ${r.note}` : "Réservation annulée.");
          loadClasses();
          loadCards();
        } catch (err) { toast(err.message, "error"); }
      });
    }
    if (t.dataset.cancelClass) {
      confirmAction(t, t.dataset.count > 0 ? "Sûre ? Les inscrits seront remboursés et prévenus. Cliquez encore" : "Cliquez encore pour confirmer", async () => {
        try {
          const r = await call(`/admin/classes/${t.dataset.cancelClass}/cancel`, { method: "POST" });
          toast(`Cours annulé (${r.cancelled_bookings} inscrit·e·s prévenu·e·s).`);
          loadClasses();
          loadCards();
        } catch (err) { toast(err.message, "error"); }
      });
    }
    if (t.dataset.deleteClass) {
      confirmAction(t, "Cliquez encore pour supprimer", async () => {
        try {
          await call(`/admin/classes/${t.dataset.deleteClass}`, { method: "DELETE" });
          toast("Cours supprimé.");
          loadClasses();
        } catch (err) { toast(err.message, "error"); }
      });
    }
  });

  $("#classes").addEventListener("change", async (e) => {
    const id = e.target.dataset.paid;
    if (!id) return;
    try {
      await call(`/admin/bookings/${id}`, { method: "PATCH", body: { paid: e.target.checked } });
    } catch (err) {
      e.target.checked = !e.target.checked;
      toast(err.message, "error");
    }
  });

  $("#classes").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const fd = Object.fromEntries(new FormData(f));
    try {
      if (f.dataset.addBooking) {
        await call("/admin/bookings", { method: "POST", body: { ...fd, class_id: Number(f.dataset.addBooking) } });
        toast(`${fd.name} est inscrit·e.`);
        loadCards();
      } else if (f.dataset.editClass) {
        const r = await call(`/admin/classes/${f.dataset.editClass}`, { method: "PATCH", body: { ...classBody(fd), capacity: Number(fd.capacity) } });
        toast(r.notified ? `Cours mis à jour. Le lien visio a été envoyé à ${r.notified} inscrit·e·s.` : "Cours mis à jour.");
      }
      loadClasses();
    } catch (err) { toast(err.message, "error"); }
  });

  // ---------- Nouveaux cours ----------
  $("#new-class").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    // L'heure saisie est l'heure de Paris (navigateur de Laure).
    const startsAt = new Date(`${fd.date}T${fd.time}`);
    if (Number.isNaN(startsAt.getTime())) return toast("Date ou heure invalide.", "error");
    try {
      const r = await call("/admin/classes", {
        method: "POST",
        body: {
          starts_at: startsAt.toISOString(),
          duration_min: Number(fd.duration) || undefined,
          capacity: Number(fd.capacity) || undefined,
          repeat_weeks: Number(fd.repeat) || 1,
          ...classBody(fd),
        },
      });
      toast(r.created > 1 ? `${r.created} cours créés.` : "Cours créé.");
      loadClasses();
      loadHighlight();
    } catch (err) { toast(err.message, "error"); }
  });

  // ---------- Lieux ----------
  // Photo redimensionnée dans le navigateur (1600 px max, JPEG) avant l'envoi : léger pour le site et la base.
  async function resizePhoto(file) {
    if (!file.type.startsWith("image/")) throw new Error("Choisissez une image (JPEG, PNG, HEIC converti…).");
    let bmp;
    try {
      bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      throw new Error("Cette image n'a pas pu être lue. Essayez une photo JPEG ou PNG.");
    }
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    let blob;
    for (const q of [0.82, 0.7, 0.6, 0.5]) {
      blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", q));
      if (blob && blob.size < 1_400_000) return blob;
    }
    throw new Error("Photo trop lourde, même réduite.");
  }

  async function uploadPhoto(id, file, path = `/admin/venues/${id}/photo`) {
    const blob = await resizePhoto(file);
    let res;
    try {
      res = await fetch(`${window.API_BASE}${path}`, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": "image/jpeg" },
        body: blob,
      });
    } catch {
      throw new Error("Connexion impossible. Vérifiez votre connexion internet et réessayez.");
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) logout();
    if (!res.ok) throw new Error(data.error || "La photo n'a pas pu être enregistrée.");
  }

  const venueHtml = (v) => `<article class="admin-class venue-admin">
      <div class="venue-photo">${v.photo_url ? `<img src="${esc(v.photo_url)}" alt="Photo de ${esc(v.name)}">` : `<span class="muted">Pas de photo</span>`}</div>
      <form class="form form-grid" data-venue="${v.id}">
        <label>Nom du lieu<input name="name" required maxlength="80" value="${esc(v.name)}"></label>
        <label>Ordre <small>(0 = en premier)</small><input name="position" type="number" min="0" max="999" value="${esc(v.position)}"></label>
        <label class="span-2">Adresse<input name="address" required maxlength="160" value="${esc(v.address)}"></label>
        <label class="span-2">Infos <small>(accès, ambiance…)</small><textarea name="info" maxlength="400" rows="2">${esc(v.info)}</textarea></label>
        <label class="span-2">Lien Google Maps <small>(vide = recherche sur l'adresse)</small><input name="maps_url" type="url" maxlength="500" value="${esc(v.maps_url_raw)}"></label>
        <label>${v.photo_url ? "Changer la photo" : "Ajouter une photo"}<input name="photo" type="file" accept="image/*"></label>
        <div class="venue-actions">
          <button class="btn btn--small" type="submit">Enregistrer</button>
          ${v.photo_url ? `<button class="link-btn" type="button" data-venue-photo-delete="${v.id}">Retirer la photo</button>` : ""}
          <button class="link-btn danger" type="button" data-venue-delete="${v.id}">Supprimer le lieu</button>
        </div>
      </form>
    </article>`;

  async function loadVenues() {
    const box = $("#venues");
    try {
      const r = await call("/admin/venues");
      box.innerHTML = r.venues.length ? r.venues.map(venueHtml).join("") : `<p class="muted">Aucun lieu. Ajoutez-en un ci-dessous.</p>`;
      $("#venue-options").innerHTML = r.venues.map((v) => `<option value="${esc(`${v.name}, ${v.address}`)}"></option>`).join("");
    } catch (err) {
      box.innerHTML = `<p class="form-msg form-msg--error">${esc(err.message)}</p>`;
    }
  }

  const venueBody = (fd) => ({ name: fd.get("name"), address: fd.get("address"), info: fd.get("info"), maps_url: fd.get("maps_url"), position: fd.get("position") ?? undefined });

  $("#venues").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector("button[type=submit]");
    const fd = new FormData(f);
    const file = fd.get("photo");
    btn.disabled = true;
    try {
      await call(`/admin/venues/${f.dataset.venue}`, { method: "PATCH", body: venueBody(fd) });
      if (file && file.size) await uploadPhoto(f.dataset.venue, file);
      toast("Lieu enregistré.");
      loadVenues();
    } catch (err) { toast(err.message, "error"); }
    finally { btn.disabled = false; }
  });

  $("#venues").addEventListener("click", (e) => {
    const t = e.target;
    if (t.dataset.venueDelete) {
      confirmAction(t, "Cliquez encore pour supprimer ce lieu", async () => {
        try {
          await call(`/admin/venues/${t.dataset.venueDelete}`, { method: "DELETE" });
          toast("Lieu supprimé (les cours déjà créés gardent leur adresse).");
          loadVenues();
        } catch (err) { toast(err.message, "error"); }
      });
    }
    if (t.dataset.venuePhotoDelete) {
      confirmAction(t, "Cliquez encore pour retirer la photo", async () => {
        try {
          await call(`/admin/venues/${t.dataset.venuePhotoDelete}/photo`, { method: "DELETE" });
          toast("Photo retirée.");
          loadVenues();
        } catch (err) { toast(err.message, "error"); }
      });
    }
  });

  $("#new-venue").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector("button[type=submit]");
    const fd = new FormData(f);
    const file = fd.get("photo");
    btn.disabled = true;
    try {
      const r = await call("/admin/venues", { method: "POST", body: venueBody(fd) });
      if (file && file.size) {
        try { await uploadPhoto(r.id, file); }
        catch (err) { toast(`Lieu ajouté, mais la photo n'a pas pu être enregistrée : ${err.message}`, "error"); f.reset(); loadVenues(); return; }
      }
      toast("Lieu ajouté.");
      f.reset();
      loadVenues();
    } catch (err) { toast(err.message, "error"); }
    finally { btn.disabled = false; }
  });

  // ---------- Encart « À découvrir » ----------
  const hlForm = $("#highlight-form");
  let hlClassId = null;

  function fillHighlightClasses() {
    const sel = hlForm.class_id;
    const keep = hlClassId ? String(hlClassId) : sel.value;
    sel.innerHTML = `<option value="">— Aucun : annonce libre —</option>` +
      upcoming.map((c) => `<option value="${c.id}">${esc(`${fmt.day(c.starts_at)} · ${fmt.time(c.starts_at)} — ${c.title}${c.kind === "atelier" ? " (atelier)" : ""}${c.visio ? " (visio)" : ""}`)}</option>`).join("");
    if (keep && !upcoming.some((c) => String(c.id) === keep)) sel.insertAdjacentHTML("beforeend", `<option value="${esc(keep)}">Cours passé ou annulé (n'est plus affiché)</option>`);
    sel.value = keep || "";
    syncHighlight();
  }
  const syncHighlight = () => { hlForm.querySelector(".hl-link").hidden = !!hlForm.class_id.value; };
  hlForm.class_id.addEventListener("change", syncHighlight);

  async function loadHighlight() {
    try {
      const { highlight: h } = await call("/admin/highlight");
      hlClassId = h.class_id;
      hlForm.enabled.checked = !!h.enabled;
      hlForm.eyebrow.value = h.eyebrow || "";
      hlForm.title.value = h.title || "";
      hlForm.text.value = h.text || "";
      hlForm.button_label.value = h.button_label || "";
      hlForm.link_url.value = h.link_url || "";
      fillHighlightClasses();
      $("#hl-photo").innerHTML = h.photo_url ? `<img src="${esc(h.photo_url)}" alt="Photo de fond de l'encart">` : `<span class="muted">Pas de photo</span>`;
      $("#hl-photo-delete").hidden = !h.photo_url;
    } catch (err) { toast(err.message, "error"); }
  }

  hlForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(hlForm);
    const btn = hlForm.querySelector("button[type=submit]");
    const file = fd.get("photo");
    btn.disabled = true;
    try {
      await call("/admin/highlight", {
        method: "PUT",
        body: {
          enabled: hlForm.enabled.checked,
          class_id: fd.get("class_id") ? Number(fd.get("class_id")) : null,
          eyebrow: fd.get("eyebrow"), title: fd.get("title"), text: fd.get("text"),
          button_label: fd.get("button_label"), link_url: fd.get("class_id") ? "" : fd.get("link_url"),
        },
      });
      if (file && file.size) await uploadPhoto(null, file, "/admin/highlight/photo");
      hlForm.photo.value = "";
      toast(hlForm.enabled.checked ? "Encart enregistré et affiché sur l'accueil." : "Encart enregistré (masqué sur l'accueil).");
      loadHighlight();
    } catch (err) { toast(err.message, "error"); }
    finally { btn.disabled = false; }
  });

  $("#hl-photo-delete").addEventListener("click", (e) => {
    confirmAction(e.target, "Cliquez encore pour retirer la photo", async () => {
      try {
        await call("/admin/highlight/photo", { method: "DELETE" });
        toast("Photo retirée.");
        loadHighlight();
      } catch (err) { toast(err.message, "error"); }
    });
  });

  // ---------- Newsletter ----------
  let subscribers = [];
  async function loadSubscribers() {
    const box = $("#subscribers");
    try {
      ({ subscribers } = await call("/admin/newsletter"));
      box.innerHTML = subscribers.length
        ? `<p><b>${subscribers.length}</b> inscrit·e·s ·
             <button class="link-btn" type="button" data-nl-copy>Copier les adresses</button> ·
             <button class="link-btn" type="button" data-nl-csv>Télécharger (CSV)</button></p>
           <div class="table-wrap"><table>
             <tr><th>Email</th><th>Inscription</th><th></th></tr>
             ${subscribers.map((s) => `<tr><td>${esc(s.email)}</td><td>${new Date(s.created_at).toLocaleDateString("fr-FR")}</td>
               <td><button class="link-btn" type="button" data-nl-remove="${s.id}">Retirer</button></td></tr>`).join("")}
           </table></div>`
        : `<p class="muted">Personne n'est encore inscrit.</p>`;
    } catch (err) {
      box.innerHTML = `<p class="form-msg form-msg--error">${esc(err.message)}</p>`;
    }
  }

  $("#subscribers").addEventListener("click", async (e) => {
    const t = e.target;
    if (t.dataset.nlCopy !== undefined) {
      try {
        await navigator.clipboard.writeText(subscribers.map((s) => s.email).join(", "));
        toast("Adresses copiées : collez-les en « Cci » de votre email.");
      } catch { toast("Copie impossible dans ce navigateur : utilisez le fichier CSV.", "error"); }
    }
    if (t.dataset.nlCsv !== undefined) {
      const csv = "email,inscription\n" + subscribers.map((s) => `${s.email},${s.created_at.slice(0, 10)}`).join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = `newsletter-laure-yoga-club-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    }
    if (t.dataset.nlRemove) {
      confirmAction(t, "Cliquez encore pour retirer", async () => {
        try {
          await call(`/admin/newsletter/${t.dataset.nlRemove}`, { method: "DELETE" });
          toast("Adresse retirée de la newsletter.");
          loadSubscribers();
        } catch (err) { toast(err.message, "error"); }
      });
    }
  });

  // ---------- Cartes ----------
  async function loadCards() {
    const box = $("#cards");
    try {
      const r = await call("/admin/cards");
      const validity = r.validity_days || 60;
      box.innerHTML = r.cards.length
        ? `<div class="table-wrap"><table>
            <tr><th>Nom</th><th>Email</th><th>Restants</th><th>Achat</th></tr>
            ${r.cards
              .map(
                (c) => `<tr>
                  <td><b>${esc(c.name)}</b></td>
                  <td>${esc(c.email)}</td>
                  <td><form class="inline-form" data-card="${c.id}"><input name="credits_left" type="number" min="0" max="50" value="${c.credits_left}"> / ${c.credits_total} <button class="link-btn" type="submit">ok</button></form></td>
                  <td>${c.gift_from_name ? `🎁 Cadeau de ${esc(c.gift_from_name)}` : c.payment === "online" ? "En ligne" : "Sur place"} · ${fmt.euros(c.amount_cents)}<br><small class="muted">achetée le ${new Date(c.created_at).toLocaleDateString("fr-FR")} · ${(() => { const end = c.expires_at ? new Date(c.expires_at).getTime() : new Date(c.created_at).getTime() + validity * 86400000; return end < Date.now() ? "<b>expirée</b>" : "valable jusqu'au " + new Date(end).toLocaleDateString("fr-FR"); })()}</small></td>
                </tr>`,
              )
              .join("")}
          </table></div>`
        : `<p class="muted">Aucune carte active.</p>`;
    } catch (err) {
      box.innerHTML = `<p class="form-msg form-msg--error">${esc(err.message)}</p>`;
    }
  }

  $("#cards").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await call(`/admin/cards/${e.target.dataset.card}`, { method: "PATCH", body: { credits_left: Number(new FormData(e.target).get("credits_left")) } });
      toast("Carte mise à jour.");
      loadCards();
    } catch (err) { toast(err.message, "error"); }
  });

  $("#new-card").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    try {
      await call("/admin/cards", {
        method: "POST",
        body: { name: fd.name, email: fd.email, amount_cents: fd.amount ? Math.round(Number(fd.amount) * 100) : undefined },
      });
      toast("Carte enregistrée.");
      e.target.reset();
      loadCards();
    } catch (err) { toast(err.message, "error"); }
  });

  function start() {
    $("#login").hidden = true;
    $("#app").hidden = false;
    loadClasses();
    loadVenues();
    loadCards();
    loadHighlight();
    loadSubscribers();
  }
  if (token) start();
})();
