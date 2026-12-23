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
  await page.route("**/rpc/get_spinout_member", (route) =>
    route.fulfill({
      json: {
        id,
        member_number: "SO-2026-001-COM",
        full_name: "Prueba Local",
        issued_on: "2026-12-22",
        category: "COM",
        status: "INACTIVA",
        city: null,
        photo: null,
      },
    }),
  );
  await page.reload();
  await page.waitForSelector("#verify");
  assert.match(await page.innerText("#state"), /INACTIVA/);
  assert(!(await page.isVisible("#admin")));
  console.log(
    "Login visible, RPC real sin registro y vista pública simulada OK",
  );
} finally {
  await browser?.close();
  server.httpServer.close();
}
