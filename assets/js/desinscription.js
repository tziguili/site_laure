// Désinscription de la newsletter (lien reçu par email : desinscription.html?t=…).
(async () => {
  const title = document.getElementById("title");
  const text = document.getElementById("text");
  const token = new URLSearchParams(location.search).get("t");
  if (!token) {
    title.textContent = "Lien invalide";
    text.textContent = "Utilisez le lien de désinscription reçu par email, ou écrivez à contact@laureyogaclub.fr.";
    return;
  }
  try {
    const r = await api("/newsletter/unsubscribe", { method: "POST", body: { token } });
    title.textContent = "C'est fait";
    text.textContent = `L'adresse ${r.email} ne recevra plus la newsletter. Au plaisir de vous retrouver sur le tapis !`;
  } catch (err) {
    title.textContent = "Désinscription impossible";
    text.textContent = `${err.message} Écrivez à contact@laureyogaclub.fr et je vous retire de la liste.`;
  }
})();
