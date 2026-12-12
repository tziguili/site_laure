// Accueil : « Prochains cours » (flèches pour passer d'un cours à l'autre, lien direct vers la réservation),
// encart « À découvrir » réglé par Laure dans l'admin, et lien « premier cours » vers le prochain cours collectif.
(() => {
  const card = document.getElementById("next-class");
  if (!card) return;
  const MAX = 10;
  const body = card.querySelector(".next-body");
  const btn = document.getElementById("next-class-btn");
  const first = document.getElementById("first-class-btn");
  const nav = card.querySelector(".next-nav");
  const count = card.querySelector(".next-count");
  const [prev, next] = card.querySelectorAll(".next-arrow");
  const place = (c) => (c.visio ? "En visio" : c.location.includes(",") ? c.location.slice(c.location.indexOf(",") + 1).trim() : c.location);
  const tags = (c) =>
    c.kind === "atelier" || c.visio
      ? `<span class="next-tags">${c.kind === "atelier" ? '<span class="pill pill--atelier">Atelier</span>' : ""}${c.visio ? '<span class="pill pill--visio">En visio</span>' : ""}</span>`
      : "";
  let list = [];
  let i = 0;

  function show() {
    const c = list[i];
    body.innerHTML = `
      <span class="cp-date"><small>${esc(fmt.dayShort(c.starts_at))}</small><b>${esc(fmt.dayNum(c.starts_at))}</b><small>${esc(fmt.month(c.starts_at))}</small></span>
      <div>
        ${tags(c)}
        <h3>${esc(c.title)}</h3>
        <p><span class="next-time">${esc(fmt.day(c.starts_at))}, ${esc(fmt.range(c.starts_at, c.duration_min))}</span><br>${esc(place(c))}</p>
        ${c.description ? `<p class="next-desc">${esc(c.description)}</p>` : ""}
      </div>`;
    btn.href = `reserver.html?cours=${c.id}#collectifs`;
    btn.textContent = c.kind === "atelier" ? "Réserver cet atelier" : "Réserver ce cours";
    count.textContent = `${i + 1} / ${list.length}`;
    prev.disabled = i === 0;
    next.disabled = i === list.length - 1;
  }
  nav.addEventListener("click", (e) => {
    const b = e.target.closest(".next-arrow");
    if (!b || b.disabled) return;
    i = Math.max(0, Math.min(list.length - 1, i + Number(b.dataset.step)));
    show();
  });

  api("/classes")
    .then((d) => {
      list = d.classes.filter((x) => x.places_left > 0).slice(0, MAX);
      if (!list.length) throw new Error("none");
      nav.hidden = list.length < 2;
      show();
      // Le tarif découverte vaut pour les cours collectifs payants (pas les ateliers)
      const firstClass = list.find((x) => x.kind !== "atelier" && x.price > 0);
      if (firstClass) first.href = `reserver.html?cours=${firstClass.id}&premier=1#collectifs`;
    })
    .catch(() => {
      card.classList.add("is-empty");
      body.textContent = "Les prochaines dates arrivent bientôt : consultez le planning ou écrivez-moi.";
    });

  // Encart « À découvrir »
  const feature = document.getElementById("feature");
  if (!feature) return;
  api("/highlight")
    .then(({ highlight: h }) => {
      if (!h) return;
      const c = h.class;
      feature.innerHTML = `
        <span class="eyebrow">${esc(h.eyebrow)}</span>
        <div class="feature-body">
          ${c ? tags(c) : ""}
          <h3>${esc(h.title)}</h3>
          ${c ? `<p class="feature-when">${esc(fmt.day(c.starts_at))}, ${esc(fmt.range(c.starts_at, c.duration_min))}</p><p class="feature-place">${esc(place(c))}</p>` : ""}
          ${h.text ? `<p>${esc(h.text)}</p>` : ""}
        </div>
        ${h.link_url ? `<a class="btn" href="${esc(h.link_url)}"${/^https:/.test(h.link_url) ? ' target="_blank" rel="noopener"' : ""}>${esc(h.button_label)}</a>` : ""}`;
      if (h.photo_url) {
        feature.classList.add("has-photo");
        feature.style.setProperty("--feature-photo", `url("${h.photo_url.replace(/"/g, "%22")}")`);
      }
      feature.hidden = false;
      document.getElementById("home-cards").classList.add("has-feature");
    })
    .catch(() => {});
})();
