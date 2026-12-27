import { categories, pageUrl } from "./config";

export function initLookup(db) {
  const form = document.getElementById("lookupForm");
  const input = document.getElementById("query");
  const list = document.getElementById("suggestions");
  const status = document.getElementById("lookupStatus");
  let timer, request;
  let active = -1;
  let leaving = false;
  const submit = form.querySelector("button");

  function highlight(index) {
    active = index;
    for (const item of list.children)
      item.setAttribute("aria-selected", String(item === list.children[index]));
    const option = list.children[index];
    if (option) {
      input.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }

  function reset() {
    clearTimeout(timer);
    request?.abort();
    form.removeAttribute("aria-busy");
    submit.disabled = leaving = false;
    list.replaceChildren();
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    highlight(-1);
    status.textContent = "";
  }

  function suggest(rows) {
    for (const member of rows.slice(0, 5)) {
      const item = document.createElement("li");
      item.id = "match-" + list.children.length;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", "false");
      const name = document.createElement("strong");
      name.textContent = member.full_name;
      const category = document.createElement("span");
      category.textContent = categories[member.category] || member.category;
      const mark = new Image();
      mark.alt = "";
      if (Object.hasOwn(categories, member.category))
        mark.src = "/cards/badge-" + member.category + ".webp";
      item.append(mark, name, category);
      item.onmousedown = (e) => e.preventDefault();
      item.onclick = () => {
        input.value = member.full_name;
        search(true);
      };
      list.append(item);
    }
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    status.textContent =
      list.children.length === 1
        ? "1 coincidencia. Elige tu nombre."
        : list.children.length + " coincidencias. Elige tu nombre.";
  }

  async function search(open) {
    reset();
    const query = input.value.trim();
    const code = query.replace(/[\s-]/g, "");
    if (/\d/.test(query) && !/^SO\d{7}(COM|DIG|AI|AIP)$/i.test(code)) {
      status.textContent = "Revisa tu código. Por ejemplo, SO-2026-009-COM.";
      return;
    }
    if ((query.match(/\p{L}/gu) || []).length < 3) {
      if (open)
        status.textContent =
          "Escribe al menos 3 letras de tu nombre o tu código completo.";
      return;
    }
    request = new AbortController();
    const { signal } = request;
    form.setAttribute("aria-busy", "true");
    if (open) submit.disabled = true;
    status.textContent = "Buscando…";
    try {
      const {
        data,
        error,
        status: http,
      } = await db
        .rpc("search_spinout_members", { p_query: query, p_open: open })
        .abortSignal(signal);
      if (signal.aborted) return;
      if (http === 429) {
        status.textContent =
          "Demasiadas búsquedas. Espera un minuto y vuelve a intentarlo.";
      } else if (error?.code === "PGRST202") {
        status.textContent =
          "La búsqueda aún no está habilitada. Puedes abrir tu credencial escaneando su QR.";
      } else if (error) throw error;
      else if (data.id) {
        status.textContent = "Abriendo tu credencial…";
        leaving = true;
        location.assign(pageUrl(data.id));
      } else if (data.duplicate) {
        status.textContent =
          "Hay varias personas con ese nombre. Ingresa tu código de miembro para distinguirlas.";
        input.focus();
        input.select();
      } else if (data.suggestions.length) suggest(data.suggestions);
      else
        status.textContent =
          "No encontramos coincidencias. Revisa tu código o nombre completo.";
    } catch {
      if (!signal.aborted)
        status.textContent =
          "No pudimos buscar tu credencial. Vuelve a intentarlo en unos instantes.";
    } finally {
      if (!signal.aborted) {
        form.removeAttribute("aria-busy");
        submit.disabled = leaving;
      }
    }
  }

  // En celular, al escribir se ocultan las insignias para que el campo y las
  // coincidencias queden por encima del teclado.
  const home = document.getElementById("lookup");
  input.onfocus = () => {
    if (!matchMedia("(max-width: 600px)").matches) return;
    home.classList.add("searching");
    scrollTo(0, 0);
  };
  input.oninput = (event) => {
    reset();
    if (!event.isComposing) timer = setTimeout(() => search(false), 250);
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (active >= 0) list.children[active].click();
    else search(true);
  };
  input.onkeydown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      reset();
    } else if (
      list.childElementCount &&
      ["ArrowUp", "ArrowDown"].includes(event.key)
    ) {
      event.preventDefault();
      const size = list.childElementCount;
      if (event.key === "ArrowDown") highlight((active + 1) % size);
      else highlight(active <= 0 ? size - 1 : active - 1);
    }
  };
  document.addEventListener("pointerdown", (event) => {
    if (form.contains(event.target)) return;
    reset();
    if (!input.value) home.classList.remove("searching");
  });
  form.onfocusout = (event) => {
    if (event.relatedTarget && !form.contains(event.relatedTarget)) reset();
  };
  window.addEventListener("pagehide", reset);
  // En celular no se abre el teclado hasta que la persona toca el campo.
  if (
    matchMedia("(hover: hover) and (pointer: fine) and (min-width: 601px)")
      .matches
  )
    input.focus();
}
