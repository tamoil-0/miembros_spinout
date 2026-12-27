export const categories = {
  COM: "SpinOut Comunidad",
  DIG: "SpinOut Digital",
  AI: "SpinOut AI",
  AIP: "SpinOut AI Premium",
};
export const url = (id) => "https://miembros.spinoutworld.org/spinout/" + id;
// El QR siempre usa url(). En local, los botones abren la página del mismo servidor.
export const pageUrl = (id) =>
  ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)
    ? new URL(url(id)).pathname
    : url(id);
export const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "America/Lima" });
export function memberStatus(m) {
  if (m.status === "VENCIDA" || (m.expires_on && m.expires_on < today()))
    return "VENCIDA";
  return m.status === "ACTIVA" ? "ACTIVA" : "INACTIVA";
}
