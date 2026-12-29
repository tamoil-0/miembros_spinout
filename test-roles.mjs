// Roles del panel, filtros y rechazos de la base, con datos ficticios.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { startLocal, admin, superadmin } from "./local.mjs";

const dir = "test-output/roles/";
await mkdir(dir, { recursive: true });
const site = await startLocal({ cacheDir: "test-output/.vite-roles" });
const rest = "**/rest/v1/spinout_members*";
let browser;

async function enter(account, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.errors = [];
  context.on("weberror", (e) => page.errors.push(e.error().message));
  page.text = (selector, value) =>
    page.waitForFunction(
      ([s, v]) => document.querySelector(s)?.innerText.includes(v),
      [selector, value],
    );
  page.shot = async (name, fullPage = true) => {
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name + " se desborda",
    );
    await page.screenshot({ path: dir + name + ".png", fullPage });
  };
  await page.goto(site.url + "admin");
  await page.fill("#loginEmail", account.email);
  await page.fill("#loginPassword", account.password);
  await page.click("#loginButton");
  await page.waitForSelector("#directory");
  return page;
}

async function asAdmin(name, viewport, number) {
  const page = await enter(admin, viewport);
  const rows = page.locator("#list li");
  assert.equal(await page.innerText("#role"), "Admin");
  await rows.first().waitFor();
  assert.equal(await page.locator(".edit, .delete").count(), 0);
  await page.shot(name + "-lista");

  // La dirección de edición tampoco abre el formulario.
  await page.evaluate(
    () =>
      (location.hash =
        "editar=" + document.querySelector("#list li").dataset.id),
  );
  await page.text("#notice", "Solo un superadmin");
  assert(!(await page.isVisible("#workspace")));

  // Crear conserva la confirmación, el enlace y las descargas.
  await page.click("#new");
  await page.text("#saveHint", "solo un superadmin");
  await page.fill("#member_number", number);
  await page.fill("#full_name", "Alta Ficticia " + name);
  // Un alta rechazada no se da por guardada.
  await page.route(rest, (route) =>
    route.fulfill({ status: 403, json: { code: "42501", message: "rls" } }),
  );
  await page.click("#save");
  await page.text("#saveError", "no tiene permiso");
  assert(!(await page.isVisible("#done")));
  await page.unroute(rest);
  await page.click("#save");
  await page.text("#doneTitle", "Credencial guardada");
  assert(!(await page.isVisible("#save")));
  assert(!(await page.isVisible("#remove")));
  assert(await page.isDisabled("#full_name"));
  assert(await page.isEnabled("#png"));
  assert(await page.isVisible("#viewPublic"));
  await page.shot(name + "-creada");
  await page.reload();
  await page.waitForSelector("#workspace");
  assert(await page.isDisabled("#full_name"));
  await page.click("#back");
  await page.waitForSelector("#directory");

  // La base rechaza a un admin aunque llame a la API directamente.
  const erased = await page.evaluate(
    async (id) => {
      const key = Object.keys(localStorage).find((k) =>
        k.includes("auth-token"),
      );
      const { access_token } = JSON.parse(localStorage[key]);
      const api = performance
        .getEntriesByType("resource")
        .find((r) => r.name.includes("/rest/v1/"))
        .name.split("?")[0];
      const reply = await fetch(api + "?id=eq." + id, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + access_token },
      });
      return reply.json();
    },
    await rows.first().getAttribute("data-id"),
  );
  assert.deepEqual(erased, []);
  assert.deepEqual(page.errors, []);
  await page.context().close();
}

async function asSuperadmin(name, viewport) {
  const page = await enter(superadmin, viewport);
  const rows = page.locator("#list li");
  assert.equal(await page.innerText("#role"), "Superadmin");
  await page.shot(name + "-lista");

  // Filtros combinados y contador
  await page.selectOption("#filterCategory", "DIG");
  assert.equal(await rows.count(), 2);
  await page.selectOption("#filterStatus", "INACTIVA");
  assert.equal(await rows.count(), 1);
  await page.text("#count", "1 de ");
  await page.shot(name + "-filtros");
  await page.fill("#search", "nadie");
  await page.text("#emptyText", "Ningún miembro coincide");
  await page.shot(name + "-vacio");
  await page.click("#emptyAction");
  assert.equal(await page.inputValue("#filterStatus"), "");
  await page.selectOption("#filterStatus", "VENCIDA");
  assert.equal(await rows.count(), 1);
  await page.click("#clear");

  // Editar carga los datos y no permite cambiar el número.
  const row = rows.filter({ hasText: "Luz Díaz" });
  await row.locator(".edit").click();
  assert.equal(await page.inputValue("#full_name"), "Luz Díaz Ficticia");
  assert.equal(await page.inputValue("#city"), "Arequipa, Perú");
  assert.equal(
    await page.evaluate(
      () => document.getElementById("member_number").readOnly,
    ),
    true,
  );
  await page.waitForTimeout(400);
  await page.shot(name + "-editar");
  const missing = (route) => route.fulfill({ status: 200, json: [] });
  await page.fill("#city", "Piura, Perú");
  await page.route(rest, missing);
  await page.click("#save");
  await page.text("#saveError", "no aplicó ningún cambio");
  assert(!(await page.isVisible("#done")));
  await page.text("#saved", "Cambios sin guardar");
  await page.shot(name + "-error", false);
  await page.unroute(rest);
  const [sent] = await Promise.all([
    page.waitForRequest((q) => q.method() === "PATCH"),
    page.click("#save"),
  ]);
  for (const key of ["id", "member_number", "category"])
    assert(!(key in sent.postDataJSON()), key);
  await page.text("#doneTitle", "Cambios guardados");
  await page.waitForTimeout(300);
  await page.shot(name + "-exito", false);
  await page.click("#back");

  // Eliminar muestra a quién, y si la base no borra nada la fila se queda.
  const before = await rows.count();
  await row.locator(".delete").click();
  await page.text("#askDetail", "Luz Díaz Ficticia");
  await page.text("#askDetail", "SO-2026-902-DIG");
  await page.waitForTimeout(300);
  await page.shot(name + "-eliminar", false);
  await page.route(rest, missing);
  await page.click("#askYes");
  await page.text("#askError", "no aplicó ningún cambio");
  await page.unroute(rest);
  await page.click("#askNo");
  assert.equal(await rows.count(), before);

  // Un respaldo guardado a medias se informa como error.
  const backup = JSON.stringify([
    {
      id: "00000000-0000-4000-8000-0000000000ff",
      member_number: "SO-2026-999-COM",
      full_name: "Respaldo Ficticio",
      category: "COM",
      issued_on: "2026-01-02",
      status: "ACTIVA",
    },
  ]);
  await page.setInputFiles("#file", {
    name: "respaldo.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup),
  });
  await page.waitForSelector("#ask[open]");
  await page.route(rest, (route) => route.fulfill({ status: 201, json: [] }));
  await page.click("#askYes");
  await page.text("#askError", "no confirmó todos");
  await page.unroute(rest);
  await page.click("#askNo");
  assert.equal(await rows.count(), before);

  // Carga lenta y fallo al cargar
  await page.route(rest, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.fulfill({ status: 500, json: { code: "XX000" } });
  });
  await page.reload();
  await page.waitForSelector("#loading");
  await page.shot(name + "-cargando", false);
  await page.waitForSelector("#retry");
  assert(!(await page.isVisible("#loading")));
  assert(!(await page.isVisible("#admin")));
  assert.deepEqual(page.errors, []);
  await page.context().close();
}

try {
  browser = await chromium.launch({ channel: "chrome" });
  const desktop = { width: 1440, height: 900 };
  const mobile = { width: 390, height: 844 };
  await Promise.all([
    asSuperadmin("superadmin-computadora", desktop),
    asSuperadmin("superadmin-celular", mobile),
  ]);
  await Promise.all([
    asAdmin("admin-computadora", desktop, "SO-2026-801-COM"),
    asAdmin("admin-celular", { width: 320, height: 640 }, "SO-2026-802-COM"),
  ]);
  console.log("Roles, filtros y rechazos de la base OK");
} finally {
  await browser?.close();
  await site.close();
}
