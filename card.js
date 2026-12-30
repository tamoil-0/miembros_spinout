import "@fontsource/poppins/latin-400.css";
import "@fontsource/poppins/latin-700.css";
import QRCode from "qrcode";
import { url, categories, memberStatus } from "./config";

export async function load(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}
const templates = new Map();
export function crop(img, zoom, x, y) {
  const c = document.createElement("canvas");
  c.width = c.height = 800;
  const { width, height } = imageCoverSize(img, 800, zoom);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#18191a";
  ctx.fillRect(0, 0, 800, 800);
  ctx.drawImage(
    img,
    ((800 - width) * (1 + x / 100)) / 2,
    ((800 - height) * (1 + y / 100)) / 2,
    width,
    height,
  );
  return c.toDataURL("image/jpeg", 0.93);
}
export async function draw(c, m) {
  if (!Object.hasOwn(categories, m.category))
    throw Error("Categoría de membresía desconocida.");
  if (!templates.has(m.category))
    templates.set(m.category, load("/cards/" + m.category + ".png"));
  const [bg, img] = await Promise.all([
    templates.get(m.category),
    m.photo ? load(m.photo) : null,
    document.fonts.load("400 30px Poppins"),
    document.fonts.load("700 14px Poppins"),
  ]);
  c.width = 3000;
  c.height = 2020;
  const g = c.getContext("2d");
  g.drawImage(bg, 0, 0);
  g.scale(8 / 3, 8 / 3);
  g.fillStyle = "#f4f4f6";
  function label(value, x, y, max, size, bold = false, align = "left") {
    g.textAlign = align;
    g.font = (bold ? "700 " : "400 ") + size + "px Poppins";
    const width = g.measureText(value).width;
    if (width > max)
      g.font = (bold ? "700 " : "400 ") + (size * max) / width + "px Poppins";
    g.fillText(value, x, y, max);
  }
  const name = m.full_name || "Nombre completo";
  g.font = "400 16px Poppins";
  if (g.measureText(name).width > 642) {
    let i = Math.floor(name.length / 2);
    const split = name.lastIndexOf(" ", i);
    if (split > i * 0.7) i = split;
    label(name.slice(0, i), 426, 169, 642, 17);
    label(name.slice(i).trim(), 426, 190, 642, 17);
  } else label(name, 426.2, 184.3, 642, 30);
  label(
    m.member_number || "SO-2026-___-" + m.category,
    378.5,
    363.6,
    186,
    14,
    true,
    "right",
  );
  label(
    m.issued_on.split("-").reverse().join(" · "),
    378.5,
    402.5,
    185,
    14,
    false,
    "right",
  );
  label(
    m.expires_on ? m.expires_on.split("-").reverse().join(" · ") : "—",
    378.5,
    442.3,
    194,
    14,
    false,
    "right",
  );
  const status = memberStatus(m);
  label(status, 378.5, 481.94, 170, 14, true, "right");
  g.beginPath();
  g.arc(368 - g.measureText(status).width, 476.6, 6, 0, 7);
  g.fill();
  label(m.city?.trim() || "—", 378.5, 520.86, 242, 14, false, "right");
  if (m.email?.trim()) {
    label("CORREO", 54, 563.39, 80, 14);
    label(m.email.trim(), 378.5, 560.14, 244, 12.38, false, "right");
    g.fillStyle = "#343539";
    g.fillRect(54, 576.4, 325, 1);
  }

  g.save();
  g.beginPath();
  g.arc(216.34, 184.88, 108.18, 0, 7);
  g.clip();
  g.fillStyle = "#18191a";
  g.fillRect(108, 76, 217, 218);
  if (img) g.drawImage(img, 108.15, 76.69, 216.375, 216.375);
  else {
    g.fillStyle = "#eee";
    label(
      name
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0])
        .join("")
        .toUpperCase(),
      216,
      205,
      170,
      56,
      true,
      "center",
    );
  }
  g.restore();
  const qr = QRCode.create(url(m.member_number), {
    errorCorrectionLevel: "M",
  }).modules;
  g.resetTransform();
  const step = Math.floor(452 / (qr.size + 8));
  g.fillStyle = "#090909";
  for (let y = 0; y < qr.size; y++)
    for (let x = 0; x < qr.size; x++)
      if (qr.get(y, x))
        g.fillRect(
          Math.round(2458 + (x - qr.size / 2) * step),
          Math.round(1190 + (y - qr.size / 2) * step),
          step,
          step,
        );
  return c;
}
function imageCoverSize(image, boxSize, zoom = 1) {
  const ratio = image.naturalWidth / image.naturalHeight;
  let width = boxSize;
  let height = boxSize;
  if (ratio > 1) width = boxSize * ratio;
  if (ratio < 1) height = boxSize / ratio;
  return { width: width * zoom, height: height * zoom };
}
