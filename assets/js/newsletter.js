// Pied de page : inscription à la newsletter.
(() => {
  document.querySelectorAll(".newsletter-form").forEach((form) => {
    const msg = form.parentElement.querySelector(".newsletter-msg");
    const note = form.parentElement.querySelector(".newsletter-note");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const show = (text) => { msg.textContent = text; msg.hidden = false; };
      if (!form.reportValidity()) return;
      const btn = form.querySelector("button");
      btn.disabled = true;
      try {
        const r = await api("/newsletter", { method: "POST", body: { email: form.email.value, hp_check: form.hp_check.value } });
        form.hidden = true;
        if (note) note.hidden = true;
        show(r.already ? "Vous êtes déjà inscrit·e, merci !" : "Merci ! Vous êtes inscrit·e à la newsletter.");
      } catch (err) {
        show(err.message);
      } finally {
        btn.disabled = false;
      }
    });
  });
})();
