/* Roda só em navegadores SEM suporte a módulos ES (script com "nomodule").
 * Escrito em ES5 de propósito: este arquivo precisa funcionar em navegador antigo. */
document.addEventListener("DOMContentLoaded", function () {
  var aviso = document.createElement("div");
  aviso.className = "aviso-navegador";
  aviso.setAttribute("role", "alert");
  aviso.textContent =
    "Seu navegador é muito antigo para o planejador funcionar. Atualize o navegador (Chrome, Firefox, Edge ou Safari) e tente de novo.";
  document.body.insertBefore(aviso, document.body.firstChild);
});
