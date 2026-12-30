export const categories = {
  COM: "SpinOut Comunidad",
  DIG: "SpinOut Digital",
  AI: "SpinOut AI",
  AIP: "SpinOut AI Premium",
};
// Los enlaces usan el número de miembro. Los QR antiguos llevan el id y siguen
// abriendo la misma página.
export const url = (ref) => "https://miembros.spinoutworld.org/spinout/" + ref;
// El QR siempre usa url(). En local, los botones abren la página del mismo servidor.
export const pageUrl = (ref) =>
  ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)
    ? new URL(url(ref)).pathname
    : url(ref);
export const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "America/Lima" });
export function memberStatus(m) {
  if (m.status === "VENCIDA" || (m.expires_on && m.expires_on < today()))
    return "VENCIDA";
  return m.status === "ACTIVA" ? "ACTIVA" : "INACTIVA";
}
