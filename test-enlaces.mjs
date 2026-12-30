// Página pública por código, enlaces antiguos y botones, con datos ficticios.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { startLocal, superadmin } from "./local.mjs";

const dir = "test-output/enlaces/";
await mkdir(dir, { recursive: true });
const site = await startLocal({ cacheDir: "test-output/.vite-enlaces" });
const code = "SO-2026-902-DIG";
const old = "00000000-0000-4000-8000-000000000002";
let browser;

async function check(name, viewport) {
  const context = await browser.newContext({ viewport });
  // Registrar lo que se comparte sin abrir el menú del sistema.
  await context.addInitScript(() => {
    window.shared = [];
    navigator.share = async (data) => void window.shared.push(data);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  context.on("weberror", (e) => errors.push(e.error().message));
  const shot = async (label) => {
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      label + " se desborda",
    );
    await page.waitForTimeout(300);
    await page.screenshot({ path: dir + name + "-" + label + ".png" });
  };
  const buttons = (selector) =>
    page
      .locator(selector + " > *")
      .evaluateAll((all) =>
        all
          .filter((b) => b.checkVisibility())
          .map(
            (b) => b.textContent.trim() + (b.matches(".primary") ? "*" : ""),
          ),
      );
  const opens = async (path) => {
    const reply = await page.goto(site.url + "spinout/" + path);
    assert.equal(reply.status(), 200);
    await page.waitForSelector("#verify");
    assert.equal(new URL(page.url()).pathname, "/spinout/" + code);
    assert.equal(await page.title(), code + " · SpinOut");
    assert.equal(await page.innerText("#holder"), "Luz Díaz Ficticia");
    assert(!(await page.innerText("body")).includes("@"));
  };

  await opens(code);
  await page.reload();
  await page.waitForSelector("#verify");
  assert.equal(await page.title(), code + " · SpinOut");
  assert.deepEqual(await buttons("#verify .actions"), [
    "Descargar PDF*",
    "Descargar PNG",
    "Compartir",
  ]);
  await shot("publica");
  await page.click("#share");
  assert.deepEqual(await page.evaluate(() => window.shared), [
    {
      title: code + " · SpinOut",
      url: "https://miembros.spinoutworld.org/spinout/" + code,
    },
  ]);
  await opens(old);
  await shot("enlace-antiguo");
  await opens("so2026902dig");

  for (const [path, message, label] of [
    ["SO-2026-777-COM", "código SO-2026-777-COM", "inexistente"],
    ["cualquier-cosa", "Este enlace no es válido"],
    ["00000000-0000-4000-8000-0000000000aa", "Membresía no encontrada"],
  ]) {
    await page.goto(site.url + "spinout/" + path);
    await page.waitForSelector("text=" + message);
    assert(!(await page.isVisible("#verify")));
    assert(await page.isVisible("#retry"));
    if (label) await shot(label);
  }
  await page.route("**/rpc/search_spinout_members", (route) =>
    route.fulfill({ status: 429, json: { code: "PT429", message: "" } }),
  );
  await page.goto(site.url + "spinout/" + code);
  await page.waitForSelector("text=Espera un minuto");
  assert.equal(await page.innerText("#retry"), "Reintentar");

  // Ventana del panel
  await page.goto(site.url + "admin");
  await page.fill("#loginEmail", superadmin.email);
  await page.fill("#loginPassword", superadmin.password);
  await page.click("#loginButton");
  await page.locator("#list li", { hasText: code }).locator(".view").click();
  await page.waitForSelector("#viewer[open]");
  assert.deepEqual(await buttons("#viewerActions"), [
    "Descargar PDF*",
    "Descargar PNG",
    "Compartir",
    "Abrir página pública",
  ]);
  assert.equal(
    await page.getAttribute("#viewerOpen", "href"),
    "/spinout/" + code,
  );
  await page.waitForTimeout(500);
  await shot("ventana");
  assert.deepEqual(errors, []);
  await context.close();
}

try {
  browser = await chromium.launch({ channel: "chrome" });
  await Promise.all([
    check("computadora", { width: 1440, height: 900 }),
    check("celular", { width: 390, height: 844 }),
    check("celular-chico", { width: 320, height: 640 }),
  ]);
  console.log("Enlaces por código, enlaces antiguos y botones OK");
} finally {
  await browser?.close();
  await site.close();
}
