import { preview } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { url, categories } from "./config.js";

const server = await preview({
  build: { outDir: process.env.SPINOUT_BUILD_DIR || "dist" },
  preview: { host: "127.0.0.1" },
});
const temp = await mkdtemp(join(tmpdir(), "spinout-public-"));
let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    hasTouch: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  page.setDefaultTimeout(10000);
  const root = server.resolvedUrls.local[0];
  const id = crypto.randomUUID();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (req) => {
    if (req.url().includes("/rest/v1/spinout_members"))
      errors.push("Consulta del directorio");
  });
  await page.goto(root);
  await page.waitForSelector("#lookup");
  assert.equal(
    await page.getAttribute("meta[name=robots]", "content"),
    "noindex",
  );
  assert(!(await page.isVisible("#login")));
  // La vista pública no ofrece controles de administración.
  assert.equal(await page.locator("a[href='/admin']").count(), 0);
  await page.goto(root + "admin");
  await page.waitForSelector("#login");
  assert(!(await page.isVisible("#admin")));
  await page.click(".brand");
  await page.waitForSelector("#query");
  // Esta consulta real usa un UUID al azar y no escribe nada.
  await page.goto(root + "spinout/" + id);
  await page.waitForSelector("text=Membresía no encontrada.");
  await page.addInitScript(() => {
    const ctx = CanvasRenderingContext2D.prototype,
      original = ctx.fillText;
    window.labels = [];
    ctx.fillText = function (...args) {
      window.labels.push(args[0]);
      return original.apply(this, args);
    };
  });
  let status = "INACTIVA",
    category = "COM",
    expires = null;
  const name = "Ángela Núñez";
  const code = "SO-2026-009-COM";
  const entry = { full_name: name, category: "COM" };
  // Interceptar todas las consultas siguientes, incluidas las de nombre.
  const searches = [];
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    assert.equal(req.method(), "POST");
    const params = req.postDataJSON();
    if (path.endsWith("/rpc/get_spinout_member")) {
      assert.equal(params.p_id, id);
      return route.fulfill({
        json: {
          id,
          member_number: code.replace("COM", category),
          full_name: name,
          issued_on: "2020-01-01",
          expires_on: expires,
          category,
          status,
          city: "Lima, Perú",
          email: "privado@example.invalid",
          photo: null,
        },
      });
    }
    assert(path.endsWith("/rpc/search_spinout_members"));
    const { p_query: q, p_open: open } = params;
    searches.push(q);
    if (q === "pendiente")
      return route.fulfill({ status: 404, json: { code: "PGRST202" } });
    if (q === "error")
      return route.fulfill({ status: 500, json: { message: "error interno" } });
    if (q === "cuota") return route.fulfill({ status: 429, json: {} });
    if (q === "lento") await new Promise((resolve) => setTimeout(resolve, 800));
    if (
      /^SO-2026-009-(COM|DIG|AI|AIP)$/.test(q) ||
      ["so2026009com", "sO 2026-009 coM"].includes(q) ||
      (open && q === name)
    )
      return route.fulfill({ json: { id } });
    if (q === "Luz Díaz" && open)
      return route.fulfill({ json: { duplicate: true } });
    const suggestions =
      q === "varios"
        ? Array.from({ length: 6 }, (_, i) => ({
            ...entry,
            full_name: "Nombre " + i,
          }))
        : q === "luz"
          ? [{ ...entry, full_name: "Luz Díaz" }]
          : ["áng", "ANG", "nunez", "NÚÑ"].includes(q)
            ? [entry]
            : [];
    return route.fulfill({ json: { suggestions } });
  });
  const lookup = async () => {
    await page.goto(root);
    await page.waitForSelector("#query");
  };
  async function capture(label) {
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (process.env.CHECK_UI) {
      await mkdir("test-output", { recursive: true });
      await page.screenshot({
        path: "test-output/" + label + ".png",
        fullPage: true,
      });
    }
  }
  const result = async () => {
    await page.waitForSelector("#verify");
    const number = code.replace("COM", category);
    await page.waitForFunction(
      (n) => document.title === n + " · SpinOut",
      number,
    );
    // Aunque se entre con el id, la dirección termina con el código.
    assert.equal(new URL(page.url()).pathname, new URL(url(number)).pathname);
    assert.equal(
      await page.getAttribute("meta[name=robots]", "content"),
      "noindex",
    );
    assert(!(await page.isVisible("#admin")));
    assert.equal(await page.innerText("#holder"), name);
    assert.equal(await page.innerText("#level"), categories[category]);
    assert.equal(await page.innerText("#publicCity"), "Lima, Perú");
    assert(
      await page.evaluate(
        () =>
          window.labels.includes("Lima, Perú") &&
          !window.labels.some((x) => x.includes("@")),
      ),
    );
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  };
  await lookup();
  await capture("lookup-desktop");
  await page.fill("#query", "Án");
  await page.waitForTimeout(320);
  assert.equal(searches.length, 0);
  await page.fill("#query", "lento");
  await page.waitForSelector("text=Buscando…");
  await page.fill("#query", "áng");
  await page.waitForSelector("[role=option]");
  await page.waitForTimeout(800);
  assert.equal(
    await page.locator("[role=option]").textContent(),
    name + categories.COM,
  );
  await page.press("#query", "Escape");
  assert.equal(await page.locator("[role=option]").count(), 0);
  await page.fill("#query", "varios");
  await page.waitForSelector("[role=option]");
  assert.equal(await page.locator("[role=option]").count(), 5);
  await page.fill("#query", "luz");
  await page.getByRole("option", { name: /Luz Díaz/ }).click();
  await page.waitForSelector("text=Hay varias personas");
  for (const [query, message] of [
    ["SO-2026-877-COM", "No encontramos"],
    ["error", "No pudimos buscar"],
    ["pendiente", "La búsqueda aún no está habilitada"],
    ["cuota", "Demasiadas búsquedas"],
  ]) {
    await page.fill("#query", query);
    await page.waitForSelector("text=" + message);
  }
  await page.fill("#query", "ANG");
  await page.waitForSelector("[role=option]");
  await page.press("#query", "ArrowDown");
  assert.equal(
    await page.getAttribute("#query", "aria-activedescendant"),
    "match-0",
  );
  await page.press("#query", "Enter");
  await result();
  assert.match(await page.innerText("#state"), /INACTIVA/);
  await capture("inactive");
  status = "ACTIVA";
  expires = "2099-12-31";
  for (const q of [code, "so2026009com", "sO 2026-009 coM"]) {
    await lookup();
    await page.fill("#query", q);
    await result();
  }
  await capture("result-desktop");
  await page.evaluate(() =>
    Object.defineProperty(navigator, "share", { value: undefined }),
  );
  await page.click("#share");
  await page.waitForSelector("text=Enlace copiado");
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    url(code),
  );
  for (const [button, ext] of [
    ["getCard", "png"],
    ["getPdf", "pdf"],
  ]) {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#" + button),
    ]);
    assert.equal(file.suggestedFilename(), code + "." + ext);
    await file.saveAs(join(temp, "public." + ext));
  }
  execFileSync("python", ["verify.py", temp, url(code)], { stdio: "inherit" });
  await page.setViewportSize({ width: 390, height: 844 });
  await lookup();
  await capture("lookup-mobile");
  await page.fill("#query", "nunez");
  await page.waitForSelector("[role=option]");
  await capture("suggest-mobile");
  await page.getByRole("option").tap();
  await result();
  await page.waitForSelector("#state.active");
  await capture("result-mobile");
  expires = "2020-01-02";
  for (category of ["DIG", "AI", "AIP"]) {
    await page.reload();
    await result();
    assert.match(await page.innerText("#state"), /VENCIDA/);
    assert(await page.evaluate(() => window.labels.includes("VENCIDA")));
    await capture("expired-" + category);
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(root + "ver-mi-credencial");
  await page.waitForSelector("#lookup");
  await capture("lookup-small");
  assert.deepEqual(errors, []);
  console.log(
    "Búsqueda, privacidad, estados, móvil, escritorio, QR, PNG y PDF públicos OK",
  );
} finally {
  await browser?.close();
  server.httpServer.close();
  await rm(temp, { recursive: true, force: true });
}
