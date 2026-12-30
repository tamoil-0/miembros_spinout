import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { startLocal, superadmin as admin } from "./local.mjs";

const python = async (...args) =>
  console.log((await promisify(execFile)("python", args)).stdout.trim());
const dir = "test-output/";
await mkdir(dir, { recursive: true });
const site = await startLocal({ seed: false, cacheDir: dir + ".vite" });
let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 1400, height: 980 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  context.on("weberror", (e) => errors.push(e.error().message));
  const text = (selector, value) =>
    page.waitForFunction(
      ([s, v]) => document.querySelector(s)?.innerText.includes(v),
      [selector, value],
    );
  const shot = (name) =>
    page.screenshot({ path: dir + name + ".png", fullPage: true });
  const fits = async () =>
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());

  // Acceso
  await page.goto(site.url + "admin");
  await page.waitForSelector("#login");
  assert(!(await page.isVisible("#admin")));
  await page.click("#loginButton");
  await text("#error-loginEmail", "Escribe tu correo");
  await text("#error-loginPassword", "Escribe tu contraseña");
  await page.fill("#loginEmail", admin.email);
  await page.fill("#loginPassword", "incorrecta");
  await page.click("#showPassword");
  assert.equal(await page.getAttribute("#loginPassword", "type"), "text");
  await page.click("#showPassword");
  assert.equal(await page.getAttribute("#loginPassword", "type"), "password");
  await page.click("#loginButton");
  await text("#loginError", "no coinciden");
  assert(await page.isEnabled("#loginButton"));
  await page.fill("#loginPassword", admin.password);
  await page.click("#loginButton");
  await page.waitForSelector("#directory");
  await text("#emptyText", "Todavía no hay miembros");

  const photo = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 600;
      c.height = 400;
      const g = c.getContext("2d");
      g.fillStyle = "#29416a";
      g.fillRect(0, 0, 600, 400);
      g.fillStyle = "#e3e7ff";
      for (const [y, r] of [
        [146, 75],
        [402, 155],
      ]) {
        g.beginPath();
        g.arc(300, y, r, 0, 7);
        g.fill();
      }
      return c.toDataURL().split(",")[1];
    }),
    "base64",
  );
  async function save(k, path) {
    const [d] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#" + k),
    ]);
    await d.saveAs(dir + path);
  }
  const link = () => page.getAttribute("#viewPublic", "href");
  const urls = [];
  const names = [
    "Miembro de Prueba Uno",
    "Alejandra Valentina de los Ángeles del Río Santa María de la Cruz Fernández Salvatierra de la Torre Villanueva del Campo Rodríguez de los Santos",
  ];

  // Crear, corregir errores, guardar y descargar en escritorio y celular
  for (const i of [1, 2]) {
    await page.setViewportSize({ width: i === 1 ? 1400 : 390, height: 980 });
    await page.click("#new");
    await page.waitForSelector("#workspace");
    assert(!(await page.isVisible("#viewPublic")));
    assert(await page.isDisabled("#png"));
    await page.click("#save");
    await text("#error-full_name", "Escribe el nombre");
    await text("#error-member_number", "Escribe el número");
    assert.equal(
      await page.evaluate(() => document.activeElement.id),
      "member_number",
    );
    await page.setInputFiles("#photo", {
      name: "roto.png",
      mimeType: "image/png",
      buffer: Buffer.from("no es una imagen"),
    });
    await text("#error-photo", "No pudimos leer");
    await page.setInputFiles("#photo", {
      name: "test.png",
      mimeType: "image/png",
      buffer: photo,
    });
    await page.waitForSelector("#zoom:enabled");
    const before = await page.getAttribute("#cropped", "src");
    await page.locator("#stage").scrollIntoViewIfNeeded();
    const box = await page.locator("#stage").boundingBox();
    await page.mouse.move(box.x + 80, box.y + 70);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 70, { steps: 3 });
    await page.mouse.up();
    await page.waitForFunction(
      (src) => document.getElementById("cropped").src !== src,
      before,
    );
    for (const [k, v] of Object.entries({
      full_name: names[i - 1],
      city: "Lima, Perú",
      email:
        i === 1
          ? "test@example.org"
          : "contacto.de.membresia.extra.largo@example.org",
      member_number: "so202600" + i,
      expires_on: "2099-12-31",
    }))
      await page.fill("#editor [name=" + k + "]", v);
    await page.click("#save");
    await page.waitForSelector("#done");
    await text("#doneTitle", "Credencial guardada");
    assert.equal(await page.inputValue("#member_number"), `SO-2026-00${i}-COM`);
    await page.click("#doneCopy");
    await text("#doneCopy", "Enlace copiado");
    urls.push(await clipboard());
    assert(urls.at(-1).endsWith(await link()));

    // Con cambios pendientes no se ofrece el QR ni las descargas.
    await page.fill("#city", "Cusco, Perú");
    await text("#saved", "Cambios sin guardar");
    assert(!(await page.isVisible("#viewPublic")));
    assert.equal(await link(), null);
    assert(await page.isDisabled("#png"));
    assert(await page.isDisabled("#pdf"));
    // Volver al valor guardado los habilita otra vez.
    await page.fill("#city", "Lima, Perú");
    await page.waitForSelector("#viewPublic");
    assert(urls.at(-1).endsWith(await link()));

    await page.click("#memberMode");
    await save("png", "member.png");
    await save("pdf", "member.pdf");
    const verified = python("verify.py", dir, urls.at(-1), "member");
    await page.click("#privateMode");
    await save("png", i + ".png");
    await save("pdf", i + ".pdf");
    await verified;
    await fits();
    await shot(i + "-ui");
    await page.click("#back");
    await page.waitForFunction(
      (n) => document.querySelectorAll("#list li").length === n,
      i,
    );
    await fits();
    await shot(i + "-lista");
  }
  assert.notEqual(...urls);
  assert(urls[0].endsWith("/spinout/SO-2026-001-COM"));
  await writeFile(dir + "urls.json", JSON.stringify(urls));

  // Buscar en la lista, ver como miembro, copiar y volver al mismo lugar
  const rows = page.locator("#list li");
  for (const [query, count] of [
    ["ANGELES", 1],
    ["so2026 001", 1],
    ["comunidad", 2],
    ["activa", 2],
    ["inactiva", 0],
  ]) {
    await page.fill("#search", query);
    assert.equal(await rows.count(), count, query);
  }
  await page.waitForSelector("#empty");
  await page.fill("#search", "uno");
  await rows.locator(".copy").click();
  assert.equal(await clipboard(), urls[0]);
  await rows.locator(".view").click();
  await page.waitForSelector("#viewer[open]");
  assert(urls[0].endsWith(await page.getAttribute("#viewerOpen", "href")));
  await shot("visor");
  await save("viewerPng", "visor-miembro.png");
  await save("viewerPdf", "visor-miembro.pdf");
  const [opened] = await Promise.all([
    context.waitForEvent("page"),
    page.click("#viewerOpen"),
  ]);
  await opened.waitForSelector("#verify");
  assert.equal(await opened.innerText("#holder"), names[0]);
  await opened.close();
  await page.click("#viewerClose");
  await rows.locator(".edit").click();
  await page.waitForSelector("#workspace");
  assert.equal(await page.inputValue("#full_name"), names[0]);
  assert(await page.locator("#categories input").first().isDisabled());

  // Atrás con cambios pide confirmación y no pierde lo escrito.
  await page.fill("#city", "Tacna, Perú");
  await page.goBack();
  await page.waitForSelector("#ask[open]");
  await page.click("#askNo");
  assert.equal(await page.inputValue("#city"), "Tacna, Perú");
  await page.click("#save");
  await text("#doneTitle", "Cambios guardados");
  await page.fill("#city", "Se descarta");
  await page.click("#back");
  await page.click("#askYes");
  await page.waitForSelector("#directory");
  assert.equal(await page.inputValue("#search"), "uno");
  assert.equal(await rows.count(), 1);
  await page.fill("#search", "tacna");
  assert.equal(await rows.count(), 1);

  // Eliminar pide confirmación, informa los fallos y borra una sola vez.
  await page.fill("#search", "");
  await page.click("#new");
  await page.fill("#full_name", "Prueba para eliminar");
  await page.fill("#member_number", "SO-2026-777-COM");
  const api = "**/rest/v1/spinout_members*";
  // Si falla el guardado no se pierde lo escrito.
  await page.route(api, (route) => route.abort());
  await page.click("#save");
  await text("#saveError", "No hay conexión");
  assert.equal(await page.inputValue("#full_name"), "Prueba para eliminar");
  await page.unroute(api);
  let inserts = 0;
  page.on("request", (q) => {
    if (q.url().includes("/spinout_members") && q.method() === "POST")
      inserts++;
  });
  await page.dblclick("#save");
  await page.waitForSelector("#done");
  assert.equal(inserts, 1);
  const erased = "/spinout/" + page.url().split("editar=")[1];
  await page.click("#remove");
  await text("#askDetail", "Prueba para eliminar");
  await text("#askDetail", "SO-2026-777-COM");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#ask", { state: "hidden" });
  await page.click("#back");
  assert.equal(await rows.count(), 3);
  await page.route(api, (route) =>
    route.fulfill({ status: 403, json: { code: "42501", message: "denied" } }),
  );
  await rows.first().locator(".delete").click();
  await page.click("#askYes");
  await text("#askError", "no tiene permiso");
  await page.unroute(api);
  await page.click("#askYes");
  await text("#toast", "Se eliminó");
  assert.equal(await rows.count(), 2);
  const gone = await context.newPage();
  await gone.goto(new URL(erased, site.url).href);
  await gone.waitForSelector("text=Membresía no encontrada.");
  await gone.close();

  // Duplicados, categorías y fechas
  await page.fill("#search", "");
  await page.click("#new");
  await page.fill("#full_name", "Prueba duplicada");
  await page.fill("#member_number", "SO-2026-001-COM");
  await page.click("#save");
  await text("#error-member_number", "ya está registrado");
  await page.fill("#member_number", "SO-2026-010-COM");
  for (const category of ["DIG", "AI", "AIP"]) {
    await page.check(`#categories [value=${category}]`);
    assert.equal(
      await page.inputValue("#member_number"),
      "SO-2026-010-" + category,
    );
  }
  await page.fill("#email", "sin-arroba");
  await page.fill("#expires_on", "2000-01-01");
  await page.click("#save");
  await text("#error-expires_on", "Revisa la fecha de vencimiento");
  await text("#error-email", "Revisa el correo");
  await page.click("#back");
  await page.click("#askYes");
  await page.waitForSelector("#directory");

  await page.click("#tools summary");
  await save("excel", "test.xlsx");
  await save("zip", "test.zip");
  await save("backup", "miembros.json");
  await page.setInputFiles("#file", dir + "miembros.json");
  await text("#notice", "Registro 1 del respaldo");

  // El miembro busca su nombre y abre la página del QR en el celular.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(site.url);
  assert.equal(await page.locator(".badges img").count(), 4);
  await fits();
  // Al escribir, el campo queda en la mitad superior, lejos del teclado.
  await page.click("#query");
  await page.waitForSelector(".badges", { state: "hidden" });
  const bar = await page.locator(".query-bar").boundingBox();
  assert(bar.y + bar.height < 340, "campo a " + bar.y);
  await page.fill("#query", "prueba uno");
  await page.getByRole("option").click();
  await page.waitForSelector("#verify");
  assert(urls[0].endsWith(new URL(page.url()).pathname));
  await text("#publicCity", "Tacna, Perú");
  await fits();
  await page.click("#verify canvas");
  await page.waitForSelector("#viewer[open]");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#viewer", { state: "hidden" });
  assert.equal(await page.locator("a[href='/admin']").count(), 0);
  assert(!(await page.innerText("body")).includes("@"));
  await save("getCard", "publica.png");

  // Cerrar sesión vuelve al acceso.
  await page.goto(site.url + "admin");
  await page.click("#logout");
  await page.waitForSelector("#login");

  assert.deepEqual(errors, []);
  await python("verify.py");
  console.log("Acceso, editor, lista, búsqueda y descargas OK");
} finally {
  await browser?.close();
  await site.close();
}
