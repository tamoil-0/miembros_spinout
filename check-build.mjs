import { preview } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1" } });
let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const root = server.resolvedUrls.local[0];
  await page.goto(root);
  await page.waitForSelector("#login");
  assert(!(await page.isVisible("#admin")));
  const id = crypto.randomUUID();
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
  let status = "INACTIVA";
  await page.route("**/rpc/get_spinout_member", (route) =>
    route.fulfill({
      json: {
        id,
        member_number: "SO-2026-001-COM",
        full_name: "Prueba Local",
        issued_on: "2026-12-22",
        category: "COM",
        status,
        city: "Lima, Perú",
        email: "privado@example.org",
        photo: null,
      },
    }),
  );
  await page.reload();
  await page.waitForSelector("#verify");
  assert.match(await page.innerText("#state"), /INACTIVA/);
  assert(!(await page.isVisible("#admin")));

  status = "ACTIVA";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForSelector("#state.active");
  assert.equal(await page.innerText("#holder"), "Prueba Local");
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.equal(await page.innerText("#publicCity"), "Lima, Perú");
  assert(
    await page.evaluate(
      () =>
        window.labels.includes("Lima, Perú") &&
        !window.labels.some((x) => x.includes("@example.org")),
    ),
  );
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#getCard"),
  ]);
  assert.equal(file.suggestedFilename(), "SO-2026-001-COM.png");
  if (process.env.CHECK_UI)
    await page.screenshot({ path: "test-output/public.png", fullPage: true });
  console.log(
    "Login visible, RPC real sin registro y vista pública simulada OK",
  );
} finally {
  await browser?.close();
  server.httpServer.close();
}
