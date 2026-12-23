import { createClient } from "@supabase/supabase-js";
import { categories, url } from "./config";
import { load, crop, draw } from "./card";
import { download, exportCard, exportAll } from "./exports";

const $ = (id) => document.getElementById(id);
const form = $("editor"),
  fields = form.elements;
const { VITE_SUPABASE_URL: rawHost, VITE_SUPABASE_PUBLISHABLE_KEY: rawKey } =
  import.meta.env;
const host = rawHost?.trim(),
  key = rawKey?.trim();
const db = host && key ? createClient(host, key) : null;
const table = () => db.from("spinout_members");
const notice = (t) => ($("notice").textContent = t);
const fail = (e) => {
  notice(
    e.code === "23505"
      ? "Ese número de miembro ya está registrado."
      : e.message || "No se pudo completar la operación.",
  );
  $("notice").scrollIntoView();
};
const run = (fn) => async (e) => {
  e?.preventDefault();
  try {
    await fn(e);
  } catch (err) {
    fail(err);
  }
};
const result = ({ data, error }) => {
  if (error) throw error;
  return data;
};
let members = [],
  id,
  source,
  photo,
  editing,
  version = 0;
const number = /^SO-[0-9]{4}-[0-9]{3}-COM$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const demo = import.meta.env.DEV && !db;
function current() {
  const values = Object.fromEntries(new FormData(form));
  for (const k in values) values[k] = values[k].trim();
  return {
    ...values,
    id,
    city: values.city || null,
    email: values.email || null,
    photo: photo || null,
  };
}
async function preview() {
  const tick = ++version;

  const record = current();
  const missing = [!record.city && "ciudad", !record.email && "correo"].filter(
    Boolean,
  );
  $("contactHint").textContent = missing.length
    ? "Sin completar · " + missing.join(" y ")
    : record.city + " · " + record.email;
  const canvas = await draw(document.createElement("canvas"), record);
  if (tick !== version) return;
  const c = $("card");
  c.width = canvas.width;
  c.height = canvas.height;
  c.getContext("2d").drawImage(canvas, 0, 0);
}
function adjust() {
  if (source)
    photo = crop(source, +$("zoom").value, +$("x").value, +$("y").value);
}
function open(m) {
  form.reset();
  source = null;
  photo = m?.photo || "";
  id = m?.id || crypto.randomUUID();
  editing = !!m;
  $("viewPublic").hidden = !editing;
  $("viewPublic").href = url(id);
  fields.member_number.readOnly = editing;
  fields.issued_on.value = new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Lima",
  });
  if (m)
    for (const input of fields)
      if (input.name) input.value = m[input.name] ?? "";
  $("saved").textContent = editing ? "Guardada" : "Borrador";
  $("save").textContent = editing
    ? "Actualizar membresía"
    : "Guardar membresía";
  for (const k of ["zoom", "x", "y"]) $(k).disabled = !photo;
  if (photo)
    load(photo)
      .then((img) => {
        if (id === m.id && !source) source = img;
      })
      .catch(fail);
  window.scrollTo(0, 0);
  return preview();
}
form.onchange = form.oninput = run(async (e) => {
  if (["zoom", "x", "y"].includes(e.target.id)) adjust();
  $("saved").textContent = "Borrador";
  await preview();
});
$("photo").onchange = run(async () => {
  const file = $("photo").files[0];
  if (!file) return;
  const src = URL.createObjectURL(file),
    token = id;
  try {
    const img = await load(src);
    if (token !== id || file !== $("photo").files[0]) return;
    source = img;
    for (const k of ["zoom", "x", "y"]) {
      $(k).disabled = false;
      $(k).value = $(k).defaultValue;
    }
    adjust();
    await preview();
  } finally {
    URL.revokeObjectURL(src);
  }
});
function validate(m) {
  if (
    !uuid.test(m.id) ||
    !number.test(m.member_number) ||
    m.category !== "COM" ||
    !["ACTIVA", "INACTIVA"].includes(m.status) ||
    typeof m.full_name !== "string" ||
    m.full_name.trim().length < 2 ||
    m.full_name.length > 160 ||
    (m.city != null && (typeof m.city !== "string" || m.city.length > 80)) ||
    (m.email != null && !/^\S+@\S+\.\S+$/.test(m.email)) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(m.issued_on) ||
    (m.photo != null &&
      (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(m.photo) ||
        m.photo.length > 1500000))
  )
    throw Error("Revisa los datos y la fotografía de la membresía.");
}
form.onsubmit = run(async () => {
  const m = current();
  validate(m);
  if (members.some((r) => r.member_number === m.member_number && r.id !== m.id))
    throw { code: "23505" };
  $("save").disabled = true;
  try {
    const { id: uid, member_number, ...changes } = m;
    if (db)
      result(
        await (
          editing ? table().update(changes).eq("id", uid) : table().insert(m)
        )
          .select("id")
          .single(),
      );
    members = [m, ...members.filter((r) => r.id !== uid)];
    render();
    if (id === uid && JSON.stringify(current()) === JSON.stringify(m)) {
      editing = true;
      $("viewPublic").hidden = false;
      $("viewPublic").href = url(uid);
      fields.member_number.readOnly = true;
      $("save").textContent = "Actualizar membresía";
      $("saved").textContent = demo ? "Solo prueba local" : "Guardada";
    }
    notice(demo ? "Prueba local sin persistencia." : "Membresía guardada.");
  } finally {
    $("save").disabled = false;
  }
});
function render() {
  const q = $("search").value.toLowerCase();
  $("list").replaceChildren();
  for (const m of members) {
    if (
      ![m.full_name, m.member_number, m.city, m.status].some((v) =>
        v?.toLowerCase().includes(q),
      )
    )
      continue;
    const row = document.createElement("div");
    row.className = "row";
    const img = new Image();
    if (m.photo) img.src = m.photo;
    else img.hidden = true;
    img.loading = "lazy";
    const text = document.createElement("span");
    text.textContent = [m.full_name, m.member_number, m.status].join(" · ");
    const link = document.createElement("a");
    link.href = url(m.id);
    link.textContent = "Verificar";
    link.target = "_blank";
    const edit = document.createElement("button");
    edit.textContent = "Editar";
    edit.onclick = run(() => open(m));
    row.append(img, text, link, edit);
    $("list").append(row);
  }
  for (const k of ["excel", "backup", "zip"]) $(k).disabled = !members.length;
}
$("search").oninput = render;
$("new").onclick = run(() => open());
for (const k of ["png", "pdf"])
  $(k).onclick = run(async () => {
    const m = current();
    validate(m);
    if (!demo && (!editing || $("saved").textContent === "Borrador"))
      throw Error("Guarda la membresía antes de descargar.");
    await exportCard(await draw(document.createElement("canvas"), m), m, k);
  });
for (const k of ["excel", "zip"])
  $(k).onclick = run(() => exportAll(members, k));
$("backup").onclick = () =>
  download(new Blob([JSON.stringify(members)]), "miembros.json");
$("import").onclick = () => $("file").click();
$("file").onchange = run(async () => {
  const data = JSON.parse(await $("file").files[0].text());
  $("file").value = "";
  if (!Array.isArray(data) || !data.length)
    throw Error("Respaldo vacío o inválido.");
  const seen = new Set(members.map((m) => m.member_number));
  const batch = [];
  for (const r of data) {
    const {
      id,
      member_number,
      full_name,
      category,
      issued_on,
      status,
      city,
      email,
      photo,
    } = r;
    const m = {
      id,
      member_number,
      full_name,
      category,
      issued_on,
      status,
      city,
      email,
      photo,
    };
    validate(m);
    if (seen.has(member_number)) throw { code: "23505" };
    seen.add(member_number);
    if (photo) await load(photo);
    batch.push(m);
  }
  if (!confirm("¿Importar " + batch.length + " registros nuevos?")) return;
  if (db) result(await table().insert(batch));
  members = [...batch, ...members];
  render();
});
$("login").onsubmit = run(async (e) => {
  result(
    await db.auth.signInWithPassword(
      Object.fromEntries(new FormData(e.target)),
    ),
  );
  location.reload();
});
$("logout").onclick = run(async () => {
  result(await db.auth.signOut());
  location.reload();
});
async function start() {
  if (location.pathname !== "/") {
    document.body.classList.add("public-page");
    document.querySelector("header").innerHTML =
      '<img src="/spinout.png" width="125" height="30" alt="SpinOut"><span>Verificación de membresía</span>';
    document.title = "Verificación de membresía · SpinOut";
    const uid = location.pathname.split("/")[2];
    if (!db || !uuid.test(uid || ""))
      throw Error("Enlace inválido. Escanea el QR de la credencial.");
    notice("Consultando la membresía…");
    const { data: m, error } = await db.rpc("get_spinout_member", {
      p_id: uid,
    });
    if (error)
      throw Error(
        "No pudimos verificar la membresía. Vuelve a cargar esta página.",
      );
    if (!m) throw Error("Membresía no encontrada.");
    const active = m.status === "ACTIVA";
    $("state").classList.toggle("active", active);
    $("state").textContent = active
      ? "✓ MEMBRESÍA ACTIVA"
      : "MEMBRESÍA INACTIVA";
    $("holder").textContent = m.full_name;
    $("serial").textContent = m.member_number;
    $("level").textContent = categories[m.category];
    $("issued").textContent = new Date(
      m.issued_on + "T12:00:00Z",
    ).toLocaleDateString("es-PE", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    const canvas = document.querySelector("#verify canvas");
    const safe = { ...m, email: "" };
    $("publicCity").textContent = m.city?.trim() || "";
    $("publicCity").hidden = !$("publicCity").textContent;
    await draw(canvas, safe);
    $("getCard").onclick = run(() => exportCard(canvas, safe, "png"));
    $("share").onclick = async () => {
      try {
        if (navigator.share)
          await navigator.share({ title: document.title, url: url(m.id) });
        else {
          await navigator.clipboard.writeText(url(m.id));
          $("feedback").textContent = "Enlace copiado";
        }
      } catch (e) {
        if (e.name !== "AbortError") $("feedback").textContent = url(m.id);
      }
    };
    notice("");
    $("verify").hidden = false;
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) location.reload();
    });

    return;
  }
  if (!demo) {
    if (!db) throw Error("Falta configurar Supabase.");
    const { session } = result(await db.auth.getSession());
    if (!session) {
      $("login").hidden = false;
      return;
    }
    $("logout").hidden = false;
    const { user } = result(await db.auth.getUser());
    if (user.app_metadata.spinout_admin !== true)
      throw Error("Se requiere acceso administrativo.");
    for (let offset = 0; ; offset += 25) {
      const rows = result(
        await table()
          .select("*")
          .order("id")
          .range(offset, offset + 24),
      );
      members.push(...rows);
      if (rows.length < 25) break;
    }
  } else
    notice(
      "Prueba local · Los datos se pierden al recargar. Los QR aún no están publicados.",
    );
  for (const [code, label] of Object.entries(categories))
    fields.category.add(new Option(label, code));
  $("admin").hidden = false;
  render();
  await open();
}
start().catch(fail);
