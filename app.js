import { createClient } from "@supabase/supabase-js";
import { categories, url, pageUrl, memberStatus, today } from "./config";
import { initLookup } from "./lookup";
import { load, crop, draw } from "./card";
import { download, exportCard, exportAll } from "./exports";

const $ = (id) => document.getElementById(id);
const form = $("editor"),
  fields = form.elements;
const { VITE_SUPABASE_URL: rawHost, VITE_SUPABASE_PUBLISHABLE_KEY: rawKey } =
  import.meta.env;
const host = rawHost?.trim(),
  key = rawKey?.trim();
const path = location.pathname.replace(/\/$/, "") || "/";
const isPublic = path !== "/admin";
const db =
  host && key
    ? createClient(
        host,
        key,
        isPublic
          ? {
              auth: {
                persistSession: false,
                autoRefreshToken: false,
                detectSessionInUrl: false,
              },
            }
          : {},
      )
    : null;
const demo = import.meta.env.DEV && !db;
const table = () => db.from("spinout_members");
const notice = (t) => ($("notice").textContent = t);
const offline = (e) =>
  !navigator.onLine || /failed to fetch|networkerror/i.test(e?.message || "");
// Los mensajes propios no llevan código. Los de Supabase llegan en inglés.
function explain(e) {
  if (e.code === "23505") return "Ese número de miembro ya está registrado.";
  if (offline(e))
    return "No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.";
  // La base no devolvió ninguna fila, así que nada cambió.
  if (e.code === "PGRST116")
    return "La base no aplicó ningún cambio. La credencial ya no existe o tu cuenta no tiene permiso. Recarga la página y, si tu rol cambió hace poco, vuelve a iniciar sesión.";
  if (e.status === 401 || ["PGRST301", "PGRST303"].includes(e.code))
    return "Tu sesión venció. Abre /admin en otra pestaña, ingresa y vuelve a intentarlo aquí.";
  if (e.status === 403 || e.code === "42501")
    return "La base rechazó la acción porque tu cuenta no tiene permiso. Si tu rol cambió hace poco, vuelve a iniciar sesión.";
  if (e.code === "23514")
    return "La base rechazó los datos. Revisa el número, la categoría y las fechas.";
  if (e.code || e.status || !e.message)
    return "No se pudo completar la operación. Inténtalo de nuevo.";
  return e.message;
}
const fail = (e) => {
  notice(explain(e));
  $("notice").scrollIntoView({ block: "center" });
};
const run = (fn) => async (e) => {
  e?.preventDefault();
  try {
    await fn(e);
  } catch (err) {
    fail(err);
  }
};
const result = ({ data, error, status }) => {
  // Los errores de la tabla no traen el código HTTP. Los de acceso, sí.
  if (error) throw Object.assign(error, { status: error.status ?? status });
  return data;
};
// Con RLS, una acción sin permiso no da error: devuelve [] y nada cambia.
const confirmed = (response) => {
  if (result(response)?.length !== 1) throw { code: "PGRST116" };
};
// Solo decide qué se muestra. Los permisos reales los aplican las políticas RLS.
let superadmin = false;
function setRole(metadata) {
  superadmin = metadata?.spinout_superadmin === true;
  if (!superadmin && metadata?.spinout_admin !== true) return false;
  $("role").textContent = superadmin ? "Superadmin" : "Admin";
  $("role").classList.toggle("super", superadmin);
  $("role").hidden = false;
  return true;
}
const number = /^SO-[0-9]{4}-[0-9]{3}-([A-Z]+)$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const day = /^\d{4}-\d{2}-\d{2}$/;

function publicCard(m) {
  const {
    id,
    full_name,
    member_number,
    issued_on,
    expires_on,
    category,
    city,
    photo,
  } = m;
  return {
    id,
    full_name,
    member_number,
    issued_on,
    expires_on,
    category,
    city,
    photo,
    status: memberStatus(m),
  };
}

/* Piezas compartidas */

async function copyLink(button, link) {
  const label = (button.dataset.label ??= button.textContent);
  try {
    await navigator.clipboard.writeText(link);
    button.textContent = "Enlace copiado";
  } catch {
    // Sin permiso de portapapeles, dejar el enlace a la vista para copiarlo.
    button.textContent = link;
  }
  clearTimeout(button.timer);
  button.timer = setTimeout(() => (button.textContent = label), 4000);
}

// Sin menú de compartir en el navegador, se copia el enlace.
async function share(button, { member_number }) {
  const link = url(member_number);
  if (!navigator.share) return copyLink(button, link);
  try {
    await navigator.share({ title: member_number + " · SpinOut", url: link });
  } catch (e) {
    if (e.name !== "AbortError") await copyLink(button, link);
  }
}

function toast(text) {
  const node = $("toast");
  node.textContent = text;
  clearTimeout(node.timer);
  node.timer = setTimeout(() => (node.textContent = ""), 6000);
}

// Descargar una sola vez aunque se pulse varias veces.
async function saveCard(button, record, type) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Preparando…";
  try {
    await exportCard(
      await draw(document.createElement("canvas"), record),
      record,
      type,
    );
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

// Mostrar la credencial al tamaño real de la pantalla para que el texto
// pequeño se lea bien. Las descargas usan siempre el dibujo original.
const shown = new Map();
function paint(canvas, drawn) {
  shown.set(canvas, drawn);
  const width = Math.min(
    drawn.width,
    Math.round(canvas.clientWidth * devicePixelRatio),
  );
  if (!width) return;
  canvas.width = width;
  canvas.height = Math.round((width * drawn.height) / drawn.width);
  const g = canvas.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(drawn, 0, 0, canvas.width, canvas.height);
}
window.addEventListener("resize", () => {
  for (const [canvas, drawn] of shown) paint(canvas, drawn);
});

let viewing = 0;
async function openViewer(record, actions) {
  const tick = ++viewing;
  const canvas = $("viewer").querySelector("canvas");
  canvas.width = canvas.width;
  $("viewerTitle").textContent = record.full_name || "Credencial";
  $("viewerActions").hidden = !actions;
  $("viewerError").textContent = "";
  // La vista pública gira la credencial en el celular para verla más grande.
  $("viewer").classList.toggle("turn", !actions);
  if (actions) {
    for (const [button, type] of [
      ["viewerPng", "png"],
      ["viewerPdf", "pdf"],
    ])
      $(button).onclick = () => {
        $("viewerError").textContent = "";
        saveCard($(button), record, type).catch(() => {
          $("viewerError").textContent =
            "No pudimos preparar la descarga. Inténtalo de nuevo.";
        });
      };
    $("viewerShare").onclick = () => share($("viewerShare"), record);
    $("viewerOpen").href = pageUrl(record.member_number);
    // Sin base de datos no existe una página pública que abrir.
    $("viewerOpen").hidden = demo;
  }
  $("viewer").showModal();
  const drawn = await draw(document.createElement("canvas"), record);
  if (tick !== viewing) return;
  paint(canvas, drawn);
}
$("viewerClose").onclick = () => $("viewer").close();
$("viewer").onclick = (e) => {
  if (e.target === $("viewer")) $("viewer").close();
};

// Con action, la ventana espera el resultado y muestra ahí mismo un posible error.
function ask({ title, text, member, yes, no, danger, action }) {
  const dialog = $("ask");
  let accepted = false,
    busy = false;
  $("askTitle").textContent = title;
  $("askText").textContent = text;
  $("askDetail").hidden = !member;
  $("askName").textContent = member?.full_name || "";
  $("askNumber").textContent = member?.member_number || "";
  $("askError").textContent = "";
  $("askYes").textContent = yes;
  $("askYes").className = danger ? "danger" : "primary";
  $("askNo").textContent = no;
  $("askYes").onclick = async () => {
    if (busy) return;
    if (action) {
      busy = $("askYes").disabled = $("askNo").disabled = true;
      $("askError").textContent = "";
      $("askYes").textContent = "Procesando…";
      try {
        await action();
      } catch (e) {
        $("askError").textContent = explain(e);
        return;
      } finally {
        busy = $("askYes").disabled = $("askNo").disabled = false;
        $("askYes").textContent = yes;
      }
    }
    accepted = true;
    dialog.close();
  };
  $("askNo").onclick = () => dialog.close();
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  dialog.showModal();
  $("askNo").focus();
  return new Promise((resolve) => {
    dialog.onclose = () => {
      // Chrome puede cerrar con Esc repetido aunque se cancele el evento.
      if (busy) dialog.showModal();
      else resolve(accepted);
    };
  });
}

/* Validación */

function fieldErrors(m) {
  const errors = {};
  if (typeof m.full_name !== "string" || m.full_name.trim().length < 2)
    errors.full_name = "Escribe el nombre completo.";
  else if (m.full_name.length > 160)
    errors.full_name = "El nombre admite hasta 160 caracteres.";
  if (!m.member_number)
    errors.member_number = "Escribe el número. Por ejemplo, SO-2026-009-COM.";
  else {
    const suffix = number.exec(m.member_number)?.[1];
    if (!suffix || !Object.hasOwn(categories, m.category))
      errors.member_number = "Usa el formato SO-2026-009-" + m.category + ".";
    else if (suffix !== m.category)
      errors.member_number =
        "El código debe terminar en -" + m.category + " para esta categoría.";
  }
  if (m.city != null && (typeof m.city !== "string" || m.city.length > 80))
    errors.city = "La ciudad admite hasta 80 caracteres.";
  if (m.email != null && !/^\S+@\S+\.\S+$/.test(m.email))
    errors.email = "Revisa el correo. Por ejemplo, nombre@ejemplo.org.";
  if (!day.test(m.issued_on)) errors.issued_on = "Elige la fecha de emisión.";
  if (
    m.expires_on &&
    (!day.test(m.expires_on) || (m.issued_on && m.expires_on < m.issued_on))
  )
    errors.expires_on =
      "Revisa la fecha de vencimiento. Debe ser igual o posterior a la emisión.";
  if (
    m.photo != null &&
    (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(m.photo) ||
      m.photo.length > 1500000)
  )
    errors.photo = "No pudimos usar esta foto. Prueba con otra imagen.";
  return errors;
}
function validate(m) {
  const [first] = Object.values(fieldErrors(m));
  if (first) throw Error(first);
  if (!uuid.test(m.id) || !["ACTIVA", "INACTIVA"].includes(m.status))
    throw Error("Revisa los datos de la membresía.");
}
function showError(name, text = "") {
  $("error-" + name).textContent = text;
  const input = $(name);
  if (text) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}
const checked = [
  "member_number",
  "full_name",
  "city",
  "email",
  "photo",
  "issued_on",
  "expires_on",
];
function showErrors(errors) {
  for (const name of checked) showError(name, errors[name]);
  const first = checked.find((name) => errors[name]);
  if (first) $(first).focus();
  return !!first;
}

/* Editor */

const columns = [
  "id",
  "member_number",
  "full_name",
  "category",
  "issued_on",
  "expires_on",
  "status",
  "city",
  "email",
  "photo",
];
// La foto y el id no salen de un campo de texto.
const typed = columns.filter((k) => !["id", "photo"].includes(k));
const snapshot = (m) => JSON.stringify(columns.map((k) => m[k] ?? null));
let members = [],
  id,
  source,
  photo,
  editing = false,
  saving = false,
  baseline = null,
  place = { x: 0, y: 0 },
  showMember = false;

function current() {
  const values = {};
  for (const name of typed) values[name] = fields[name].value.trim();
  return {
    ...values,
    id,
    expires_on: values.expires_on || null,
    city: values.city || null,
    email: values.email || null,
    photo: photo || null,
  };
}
const dirty = () => baseline !== null && snapshot(current()) !== baseline;

// El enlace del QR y las descargas solo se ofrecen con lo que ya está guardado.
function refreshState() {
  const changed = dirty();
  const ready = editing && !changed;
  $("saved").textContent = changed
    ? "Cambios sin guardar"
    : editing
      ? demo
        ? "Solo prueba local"
        : "Guardada"
      : "Sin guardar";
  $("saved").classList.toggle("dirty", changed);
  $("viewPublic").hidden = !ready || demo;
  if (ready) $("viewPublic").href = pageUrl(current().member_number);
  else $("viewPublic").removeAttribute("href");
  for (const k of ["png", "pdf"]) $(k).disabled = !ready;
  $("pendingHint").textContent = ready
    ? ""
    : editing
      ? "Guarda los cambios para descargar la credencial o abrir el enlace del QR."
      : "Guarda la credencial para descargarla o abrir el enlace del QR.";
  if (changed) $("done").hidden = true;
}

let drawing = false,
  queued = false;
async function preview() {
  if (drawing) return void (queued = true);
  drawing = true;
  try {
    do {
      queued = false;
      const record = current();
      const canvas = await draw(
        document.createElement("canvas"),
        showMember ? publicCard(record) : record,
      );
      paint($("card"), canvas);
    } while (queued);
  } finally {
    drawing = false;
  }
}
function setMode(member) {
  showMember = member;
  $("privateMode").setAttribute("aria-pressed", String(!member));
  $("memberMode").setAttribute("aria-pressed", String(member));
  $("modeHint").textContent = member
    ? "Así la ve el miembro. Las descargas omiten el correo."
    : "Las descargas incluyen el correo, si lo completaste.";
}
$("privateMode").onclick = run(() => (setMode(false), preview()));
$("memberMode").onclick = run(() => (setMode(true), preview()));
$("card").onclick = run(() => {
  const record = current();
  return openViewer(showMember ? publicCard(record) : record);
});

function showPhoto() {
  $("cropped").hidden = !photo;
  if (photo) $("cropped").src = photo;
  else $("cropped").removeAttribute("src");
  $("removePhoto").hidden = $("zoomField").hidden = !photo;
  $("photoLabel").textContent = photo ? "Cambiar foto" : "Elegir foto";
  $("stage").classList.toggle("ready", !!source);
  $("stage").tabIndex = source ? 0 : -1;
  $("zoom").disabled = !source;
  $("photoHint").textContent = photo
    ? "Arrastra la foto dentro del círculo para centrar el rostro. Acércala si no se mueve."
    : "JPG, PNG o WebP. Sin foto se muestran las iniciales.";
}
let framing = 0;
function adjust() {
  if (framing) return;
  framing = requestAnimationFrame(() => {
    framing = 0;
    if (!source) return;
    photo = crop(source, +$("zoom").value, place.x, place.y);
    showPhoto();
    refreshState();
    preview().catch(fail);
  });
}
function resetPhoto() {
  cancelAnimationFrame(framing);
  framing = 0;
  place = { x: 0, y: 0 };
  $("zoom").value = 1;
}
// Mover la foto en unidades del recorte de 800 px que usa la credencial.
function move(dx, dy) {
  if (!source) return;
  const { naturalWidth: w, naturalHeight: h } = source;
  const scale = Math.max(800 / w, 800 / h) * $("zoom").value;
  const shift = (value, delta, size) =>
    size - 800 < 1
      ? value
      : Math.max(-100, Math.min(100, value + (delta * 200) / (800 - size)));
  place = {
    x: shift(place.x, dx, w * scale),
    y: shift(place.y, dy, h * scale),
  };
  adjust();
}
let grip = null;
$("stage").onpointerdown = (e) => {
  if (!source || e.button) return;
  grip = { x: e.clientX, y: e.clientY, pointer: e.pointerId };
  $("stage").setPointerCapture(e.pointerId);
};
$("stage").onpointermove = (e) => {
  if (grip?.pointer !== e.pointerId) return;
  const k = 800 / $("stage").clientWidth;
  move((e.clientX - grip.x) * k, (e.clientY - grip.y) * k);
  grip.x = e.clientX;
  grip.y = e.clientY;
};
$("stage").onpointerup = $("stage").onpointercancel = () => (grip = null);
$("stage").onkeydown = (e) => {
  const step = {
    ArrowLeft: [-16, 0],
    ArrowRight: [16, 0],
    ArrowUp: [0, -16],
    ArrowDown: [0, 16],
  }[e.key];
  if (!step || !source) return;
  e.preventDefault();
  move(...step);
};
$("photo").onchange = run(async () => {
  const file = $("photo").files[0];
  if (!file) return;
  const src = URL.createObjectURL(file),
    token = id;
  try {
    const img = await load(src);
    if (token !== id || file !== $("photo").files[0]) return;
    resetPhoto();
    source = img;
    showError("photo");
    adjust();
  } catch {
    if (token === id)
      showError("photo", "No pudimos leer esa imagen. Usa JPG, PNG o WebP.");
  } finally {
    URL.revokeObjectURL(src);
  }
});
// Permitir elegir otra vez el mismo archivo.
$("photo").onclick = () => ($("photo").value = "");
$("removePhoto").onclick = run(() => {
  source = null;
  photo = "";
  resetPhoto();
  $("photo").value = "";
  showError("photo");
  showPhoto();
  refreshState();
  $("photo").focus();
  return preview();
});

function lockIdentity() {
  for (const input of $("categories").querySelectorAll("input"))
    input.disabled = editing;
  fields.member_number.readOnly = editing;
  // Un admin puede crear, pero lo guardado solo lo cambia un superadmin.
  const locked = editing && !superadmin;
  for (const group of form.querySelectorAll("fieldset"))
    group.disabled = locked;
  form.querySelector(".save-bar").hidden = locked;
  $("saveHint").textContent = superadmin
    ? ""
    : "Revisa los datos. Después de guardar, solo un superadmin podrá cambiarlos.";
  if (locked) {
    source = null;
    showPhoto();
  }
  $("numberHint").textContent = editing
    ? "La categoría y el número no se pueden cambiar."
    : "La categoría y el número quedan fijos al guardar.";
  $("editorTitle").textContent = locked
    ? "Credencial"
    : editing
      ? "Editar credencial"
      : "Nueva credencial";
  $("save").textContent = editing ? "Guardar cambios" : "Guardar credencial";
  $("remove").hidden = !editing || !superadmin;
}
function open(m) {
  form.reset();
  resetPhoto();
  source = null;
  photo = m?.photo || "";
  id = m?.id || crypto.randomUUID();
  editing = !!m;
  $("done").hidden = true;
  $("saveError").textContent = "";
  for (const name of checked) showError(name);
  fields.issued_on.value = today();
  if (m) for (const name of typed) fields[name].value = m[name] ?? "";
  fields.member_number.placeholder = "SO-2026-009-" + fields.category.value;
  lockIdentity();
  showPhoto();
  setMode(false);
  baseline = snapshot(current());
  refreshState();
  if (photo && superadmin)
    load(photo)
      .then((img) => {
        if (id !== m.id || source || photo !== m.photo) return;
        source = img;
        showPhoto();
      })
      .catch(() => showError("photo", "No pudimos abrir la foto guardada."));
  return preview();
}
// Completar guiones y sufijo cuando se escribe SO2026009.
function tidyNumber() {
  const input = fields.member_number;
  const parts = input.value
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .match(/^(?:SO)?(\d{4})(\d{3})(COM|DIG|AIP|AI)?$/);
  if (parts && !editing)
    input.value = [
      "SO",
      parts[1],
      parts[2],
      parts[3] || fields.category.value,
    ].join("-");
}
form.oninput = run((e) => {
  const { name, id: control } = e.target;
  if (control === "photo") return;
  if (control === "zoom") return adjust();
  if (name === "category" && !editing) {
    const suffix = "-" + fields.category.value;
    fields.member_number.placeholder = "SO-2026-009" + suffix;
    fields.member_number.value = fields.member_number.value.replace(
      /-[A-Z]+$/,
      suffix,
    );
  }
  $("saveError").textContent = "";
  // Un error visible se corrige mientras se escribe.
  const errors = fieldErrors(current());
  for (const k of checked)
    if (k !== "photo" && $("error-" + k).textContent) showError(k, errors[k]);
  refreshState();
  return preview();
});
form.onchange = run((e) => {
  const { name } = e.target;
  if (name === "member_number") {
    tidyNumber();
    refreshState();
    preview().catch(fail);
  }
  if (checked.includes(name) && e.target.value)
    showError(name, fieldErrors(current())[name]);
});
form.onsubmit = async (e) => {
  e.preventDefault();
  if (saving || (editing && !superadmin)) return;
  tidyNumber();
  const m = current();
  const errors = fieldErrors(m);
  if (members.some((r) => r.member_number === m.member_number && r.id !== m.id))
    errors.member_number = explain({ code: "23505" });
  $("saveError").textContent = "";
  if (showErrors(errors)) return;
  const update = editing;
  saving = true;
  $("save").disabled = true;
  $("save").setAttribute("aria-busy", "true");
  $("save").textContent = "Guardando…";
  try {
    validate(m);
    const { id: uid, member_number, category, ...changes } = m;
    if (db)
      confirmed(
        await (
          update ? table().update(changes).eq("id", uid) : table().insert(m)
        ).select("id"),
      );
    if (update)
      members = members.map((r) => (r.id === uid ? { ...r, ...m } : r));
    else members = [m, ...members];
    render();
    if (id === uid) {
      editing = true;
      baseline = snapshot(m);
      if (location.hash === "#nueva")
        history.replaceState(
          null,
          "",
          (here = (superadmin ? "#editar=" : "#credencial=") + uid),
        );
      if (!dirty()) {
        $("doneTitle").textContent = update
          ? "Cambios guardados"
          : "Credencial guardada";
        $("doneText").textContent = m.full_name + ", " + m.member_number;
        $("done").hidden = false;
        $("done").scrollIntoView({ block: "center" });
      }
    }
  } catch (err) {
    if (err.code === "23505") showErrors({ member_number: explain(err) });
    else $("saveError").textContent = "No se guardó. " + explain(err);
  } finally {
    saving = false;
    $("save").disabled = false;
    $("save").removeAttribute("aria-busy");
    lockIdentity();
    refreshState();
    // El botón de guardar desaparece y se llevaría el foco.
    if (editing && !superadmin) $("editorTitle").focus({ preventScroll: true });
  }
};
for (const k of ["png", "pdf"])
  $(k).onclick = run(async () => {
    const m = current();
    validate(m);
    if (!editing || dirty())
      throw Error("Guarda la credencial antes de descargar.");
    try {
      await saveCard($(k), showMember ? publicCard(m) : m, k);
    } finally {
      refreshState();
    }
  });
async function remove(m) {
  if (!superadmin) return;
  const gone = await ask({
    title: "¿Eliminar esta credencial?",
    member: m,
    text: "Se borrará el registro y su QR dejará de funcionar. No se puede deshacer. Si solo quieres suspenderla, cambia su estado a Inactiva.",
    yes: "Eliminar",
    no: "Cancelar",
    danger: true,
    action: async () => {
      if (db) confirmed(await table().delete().eq("id", m.id).select("id"));
    },
  });
  if (!gone) return;
  members = members.filter((r) => r.id !== m.id);
  if (id === m.id) baseline = null;
  render();
  if (location.hash) home();
  else $("search").focus({ preventScroll: true });
  toast("Se eliminó la credencial de " + m.full_name + ".");
}
$("remove").onclick = run(() => remove(members.find((m) => m.id === id)));
$("doneCopy").onclick = () =>
  copyLink($("doneCopy"), url(current().member_number));

/* Lista */

const plain = (t) =>
  (t || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
function render() {
  const q = plain($("search").value);
  const code = q.replace(/[\s-]/g, "");
  const category = $("filterCategory").value,
    wanted = $("filterStatus").value;
  const found = members.filter(
    (m) =>
      (!category || m.category === category) &&
      (!wanted || memberStatus(m) === wanted) &&
      (!q ||
        [m.full_name, m.city, categories[m.category]].some((v) =>
          plain(v).includes(q),
        ) ||
        plain(memberStatus(m)).startsWith(q) ||
        (code && plain(m.member_number).replace(/-/g, "").includes(code))),
  );
  $("list").replaceChildren(
    ...found.map((m) => {
      const row = document.createElement("li");
      row.dataset.id = m.id;
      let face;
      if (m.photo) {
        face = new Image();
        face.className = "avatar";
        face.alt = "";
        face.loading = "lazy";
        face.src = m.photo;
      } else {
        face = element(
          "span",
          "avatar",
          m.full_name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((s) => s[0])
            .join("")
            .toUpperCase(),
        );
        face.setAttribute("aria-hidden", "true");
      }
      const person = element("div", "person", "");
      person.append(
        element("strong", "", m.full_name),
        element("span", "", m.member_number),
        element("span", "", categories[m.category]),
      );
      const status = memberStatus(m);
      const state = element(
        "span",
        "status " + status.toLowerCase(),
        status[0] + status.slice(1).toLowerCase(),
      );
      const actions = element("div", "row-actions", "");
      for (const [name, label, action] of [
        superadmin && [
          "edit",
          "Editar",
          () => (location.hash = "editar=" + m.id),
        ],
        ["view", "Ver", run(() => openViewer(publicCard(m), true))],
        [
          "copy",
          "Copiar enlace",
          (e) => copyLink(e.currentTarget, url(m.member_number)),
        ],
        superadmin && ["delete", "Eliminar", run(() => remove(m))],
      ].filter(Boolean)) {
        const button = element("button", name, label);
        button.setAttribute("aria-description", m.full_name);
        if (name === "delete") button.classList.add("danger");
        button.onclick = action;
        actions.append(button);
      }
      row.append(face, person, state, actions);
      return row;
    }),
  );
  const total = members.length;
  const filtered = !!(q || category || wanted);
  $("clear").hidden = !filtered || !found.length;
  $("count").textContent = !total
    ? ""
    : filtered
      ? found.length + " de " + total + (total === 1 ? " miembro" : " miembros")
      : total + (total === 1 ? " miembro" : " miembros");
  $("empty").hidden = found.length > 0;
  $("emptyText").textContent = total
    ? "Ningún miembro coincide con la búsqueda y los filtros."
    : "Todavía no hay miembros registrados.";
  $("emptyAction").textContent = total
    ? "Limpiar filtros"
    : "Crear la primera credencial";
  for (const k of ["excel", "backup", "zip"]) $(k).disabled = !total;
}
$("search").oninput = render;
$("filterCategory").onchange = $("filterStatus").onchange = render;
$("clear").onclick = $("emptyAction").onclick = () => {
  if (!members.length) return (location.hash = "nueva");
  $("search").value = $("filterCategory").value = $("filterStatus").value = "";
  render();
  $("search").focus();
};

/* Navegación entre la lista y el editor, con el botón Atrás del navegador */

let here = null,
  asking = false,
  scrolled = 0;
const home = () => (location.hash = "");
$("new").onclick = $("another").onclick = () => (location.hash = "nueva");
$("back").onclick = $("doneBack").onclick = home;
const canLeave = async () =>
  !dirty() ||
  ask({
    title: "Hay cambios sin guardar",
    text: "Si sales ahora, se pierden los cambios de esta credencial.",
    yes: "Descartar cambios",
    no: "Seguir editando",
  });
async function route() {
  const want = location.hash;
  if (want === here) return;
  if (here && dirty()) {
    history.pushState(null, "", here);
    if (asking) return;
    asking = true;
    const leave = await canLeave();
    asking = false;
    if (!leave) return;
    baseline = null;
    location.hash = want;
    if (!want) await route();
    return;
  }
  const [, mode, uid] = want.match(/^#(editar|credencial)=(.+)$/) || [];
  const member = members.find((m) => m.id === uid);
  const forbidden = mode === "editar" && !superadmin;
  if (want && want !== "#nueva" && (!member || forbidden)) {
    notice(
      forbidden
        ? "Solo un superadmin puede editar credenciales."
        : "No encontramos esa credencial en la lista.",
    );
    history.replaceState(null, "", location.pathname);
    here = null;
    return route();
  }
  if (!here) scrolled = here === null ? 0 : scrollY;
  const previous = here;
  here = want;
  $("directory").hidden = !!want;
  $("workspace").hidden = !want;
  if (!want) document.title = "Miembros · SpinOut";
  if (want) {
    notice(demo ? "Prueba local. Los datos se pierden al recargar." : "");
    const ready = open(member);
    document.title = $("editorTitle").textContent + " · SpinOut";
    scrollTo(0, 0);
    $("editorTitle").focus({ preventScroll: true });
    await ready;
  } else {
    baseline = null;
    scrollTo(0, scrolled);
    const last = previous?.match(/^#editar=(.+)$/)?.[1];
    if (last)
      $("list")
        .querySelector('[data-id="' + last + '"] .edit')
        ?.focus({ preventScroll: true });
  }
}
window.addEventListener("beforeunload", (e) => {
  if (dirty() || saving) e.preventDefault();
});

/* Exportar e importar */

for (const k of ["excel", "zip"])
  $(k).onclick = run(async () => {
    const label = $(k).textContent;
    $(k).disabled = true;
    $(k).textContent = "Preparando…";
    try {
      await exportAll(members, k);
    } finally {
      $(k).textContent = label;
      $(k).disabled = false;
    }
  });
$("backup").onclick = () =>
  download(new Blob([JSON.stringify(members)]), "miembros.json");
$("import").onclick = () => $("file").click();
$("file").onchange = run(async () => {
  const text = await $("file").files[0].text();
  $("file").value = "";
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    // Se informa abajo junto con los respaldos vacíos.
  }
  if (!Array.isArray(data) || !data.length)
    throw Error("Respaldo vacío o inválido.");
  const seen = new Set(members.map((m) => m.member_number));
  const batch = [];
  for (const [i, r] of data.entries()) {
    const m = Object.fromEntries(columns.map((k) => [k, r?.[k] ?? null]));
    try {
      validate(m);
      if (seen.has(m.member_number)) throw { code: "23505" };
      if (m.photo) await load(m.photo);
    } catch (e) {
      throw Error("Registro " + (i + 1) + " del respaldo: " + explain(e));
    }
    seen.add(m.member_number);
    batch.push(m);
  }
  const count = batch.length === 1 ? "1 registro" : batch.length + " registros";
  if (
    !(await ask({
      title: "Importar respaldo",
      text: "Se agregará " + count + " a la lista de miembros.",
      yes: "Importar",
      no: "Cancelar",
      action: async () => {
        if (!db) return;
        const rows = result(await table().insert(batch).select("id"));
        if (rows?.length !== batch.length)
          throw Error(
            "La base no confirmó todos los registros. Recarga la página y revisa la lista antes de reintentar.",
          );
      },
    }))
  )
    return;
  members = [...batch, ...members];
  $("tools").open = false;
  render();
  toast("Se importó " + count + ".");
});
document.addEventListener("pointerdown", (e) => {
  if (!$("tools").contains(e.target)) $("tools").open = false;
});
$("tools").onkeydown = (e) => {
  if (e.key !== "Escape") return;
  $("tools").open = false;
  $("tools").querySelector("summary").focus();
};

/* Sesión */

$("showPassword").onclick = () => {
  const show = $("loginPassword").type === "password";
  $("loginPassword").type = show ? "text" : "password";
  $("showPassword").textContent = show ? "Ocultar" : "Mostrar";
  $("showPassword").setAttribute(
    "aria-label",
    show ? "Ocultar contraseña" : "Mostrar contraseña",
  );
};
$("login").oninput = (e) => {
  showError(e.target.id);
  $("loginError").textContent = "";
};
$("login").onsubmit = async (e) => {
  e.preventDefault();
  const button = $("loginButton");
  if (button.disabled) return;
  const email = $("loginEmail").value.trim(),
    password = $("loginPassword").value;
  showError(
    "loginEmail",
    !email
      ? "Escribe tu correo."
      : /^\S+@\S+\.\S+$/.test(email)
        ? ""
        : "Revisa el correo. Por ejemplo, nombre@ejemplo.org.",
  );
  showError("loginPassword", password ? "" : "Escribe tu contraseña.");
  $("loginError").textContent = "";
  const invalid = $("login").querySelector("[aria-invalid]");
  if (invalid) return invalid.focus();
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = "Ingresando…";
  try {
    result(await db.auth.signInWithPassword({ email, password }));
    location.reload();
  } catch (err) {
    $("loginError").textContent =
      err.code === "invalid_credentials"
        ? "El correo o la contraseña no coinciden. Revísalos e inténtalo de nuevo."
        : err.status === 429
          ? "Demasiados intentos. Espera unos minutos y vuelve a probar."
          : offline(err)
            ? explain(err)
            : "No pudimos iniciar sesión. Inténtalo de nuevo en unos instantes.";
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.textContent = "Ingresar";
  }
};
$("logout").onclick = run(async () => {
  if (!(await canLeave())) return;
  baseline = null;
  $("logout").disabled = true;
  try {
    result(await db.auth.signOut());
    location.assign("/admin");
  } finally {
    $("logout").disabled = false;
  }
});

/* Página pública de una membresía */

// Leer el código de la dirección aunque llegue en minúsculas o sin guiones.
function codeFrom(ref) {
  const parts = ref
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .match(/^SO(\d{4})(\d{3})(COM|DIG|AIP|AI)$/);
  return parts && ["SO", ...parts.slice(1)].join("-");
}
async function publicCall(name, params) {
  const { data, error, status } = await db.rpc(name, params);
  if (error)
    throw Object.assign(
      Error(
        status === 429
          ? "Hay demasiadas consultas en este momento. Espera un minuto y vuelve a intentarlo."
          : "No pudimos verificar la membresía.",
      ),
      { retry: true },
    );
  return data;
}
async function showMembership() {
  document.title = "Credencial · SpinOut";
  const ref = path.match(/^\/spinout\/([^/]+)$/)?.[1] || "";
  const code = codeFrom(ref);
  if (!db || !(code || uuid.test(ref)))
    throw Error(
      "Este enlace no es válido. Revisa el código, por ejemplo SO-2026-009-COM, o escanea el QR de la credencial.",
    );
  notice("Consultando la membresía…");
  let uid = ref;
  if (code) {
    const found = await publicCall("search_spinout_members", {
      p_query: code,
      p_open: true,
    });
    uid = found?.id;
    if (!uid)
      throw Error(
        "No encontramos ninguna credencial con el código " +
          code +
          ". Revisa que esté bien escrito.",
      );
  }
  const m = await publicCall("get_spinout_member", { p_id: uid });
  if (!m) throw Error("Membresía no encontrada.");
  document.title = m.member_number + " · SpinOut";
  // Un enlace antiguo, con el id, pasa a mostrar la dirección con el código.
  const address = new URL(url(m.member_number)).pathname;
  if (location.pathname !== address) history.replaceState(null, "", address);
  const status = memberStatus(m);
  $("state").classList.toggle("active", status === "ACTIVA");
  $("state").textContent =
    (status === "ACTIVA" ? "✓ " : "") + "MEMBRESÍA " + status;
  $("holder").textContent = m.full_name;
  $("serial").textContent = m.member_number;
  $("level").textContent = categories[m.category];
  const formatDate = (value) =>
    new Date(value + "T12:00:00Z").toLocaleDateString("es-PE", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  $("issued").textContent = formatDate(m.issued_on);
  $("validity").hidden = !m.expires_on;
  if (m.expires_on) $("expiry").textContent = formatDate(m.expires_on);
  const visible = document.querySelector("#verify canvas");
  const safe = publicCard({ ...m, id: uid });
  $("publicCity").textContent = m.city?.trim() || "";
  $("place").hidden = !$("publicCity").textContent;
  const canvas = await draw(document.createElement("canvas"), safe);
  visible.onclick = () => openViewer(safe).catch(fail);
  for (const [button, type] of [
    ["getCard", "png"],
    ["getPdf", "pdf"],
  ]) {
    $(button).onclick = async () => {
      $("feedback").textContent = "";
      try {
        await saveCard($(button), safe, type);
      } catch {
        $("feedback").textContent =
          "No pudimos descargar la credencial. Inténtalo de nuevo.";
      }
    };
  }
  $("share").onclick = () => share($("share"), safe);
  notice("");
  $("verify").hidden = false;
  paint(visible, canvas);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
}

function offerRetry(e) {
  document.body.classList.add("message");
  $("retry").hidden = false;
  $("retry").textContent = e.retry ? "Reintentar" : "Ver mi credencial";
  if (e.retry) $("retry").href = location.pathname;
}
async function start() {
  if (isPublic) {
    if (path === "/" || path === "/ver-mi-credencial") {
      document.title = "Ver mi credencial · SpinOut";
      document.body.classList.add("home");
      $("lookup").hidden = false;
      initLookup(db);
      return;
    }
    try {
      await showMembership();
      $("lookupLink").hidden = false;
    } catch (e) {
      offerRetry(e);
      throw e;
    }
    return;
  }
  document.title = "Administración · SpinOut";
  document.body.classList.add("private");
  $("area").hidden = false;
  if (demo) setRole({ spinout_superadmin: true });
  else {
    if (!db) throw Error("Falta configurar Supabase.");
    const { session } = result(await db.auth.getSession());
    if (!session) {
      $("login").hidden = false;
      return;
    }
    $("logout").hidden = false;
    notice("Cargando miembros…");
    $("loading").hidden = false;
    const { data, error } = await db.auth.getUser();
    if (error && !offline(error) && [401, 403].includes(error.status)) {
      // La sesión guardada ya no es válida.
      await db.auth.signOut({ scope: "local" });
      notice("Tu sesión venció. Ingresa de nuevo.");
      $("logout").hidden = true;
      $("login").hidden = false;
      return;
    }
    if (!error && !setRole(data.user.app_metadata))
      throw Error(
        "Esta cuenta no tiene acceso administrativo. Cierra sesión e ingresa con otra.",
      );
    try {
      if (error) throw error;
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
    } catch (e) {
      offerRetry({ retry: true });
      throw e;
    }
    // Lo más reciente primero.
    members.sort((a, b) =>
      (b.created_at || "").localeCompare(a.created_at || ""),
    );
    notice("");
  }
  if (demo) notice("Prueba local. Los datos se pierden al recargar.");
  for (const [code, label] of Object.entries(categories)) {
    const option = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "category";
    input.value = code;
    input.defaultChecked = code === "COM";
    const mark = new Image();
    mark.src = "/cards/badge-" + code + ".webp";
    mark.alt = "";
    option.append(input, mark, label.replace("SpinOut ", ""));
    $("categories").append(option);
    $("filterCategory").add(new Option(label.replace("SpinOut ", ""), code));
  }
  $("loading").hidden = true;
  $("admin").hidden = false;
  render();
  window.addEventListener("hashchange", () => route().catch(fail));
  await route();
}
start()
  .catch(fail)
  .finally(() => ($("loading").hidden = true));
