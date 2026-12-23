import { createServer } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const dir = "test-output/";
await mkdir(dir, { recursive: true });
const server = await createServer({
  configFile: false,
  envDir: false,
  define: {
    "import.meta.env.VITE_SUPABASE_URL": '""',
    "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": '""',
  },
  server: { host: "127.0.0.1" },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => console.error(e));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("#admin");
  assert.match(await page.innerText("#notice"), /Prueba local/);
  const photo = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 400;
    const g = c.getContext("2d");
    g.fillStyle = "#29416a";
    g.fillRect(0, 0, 400, 400);
    g.fillStyle = "#e3e7ff";
    for (const [y, r] of [
      [146, 75],
      [402, 155],
    ]) {
      g.beginPath();
      g.arc(200, y, r, 0, 7);
      g.fill();
    }
    return c.toDataURL().split(",")[1];
  });
  async function save(k, path) {
    const [d] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#" + k),
    ]);
    await d.saveAs(dir + path);
  }
  const urls = [];
  for (const i of [1, 2]) {
    await page.setViewportSize({ width: i === 1 ? 1400 : 390, height: 980 });
    await page.click("#new");
    await page.setInputFiles("#photo", {
      name: "test.png",
      mimeType: "image/png",
      buffer: Buffer.from(photo, "base64"),
    });
    await page.waitForSelector("#zoom:enabled");
    const name =
      i === 1
        ? "Miembro de Prueba Uno"
        : "Alejandra Valentina de los Ángeles del Río Santa María de la Cruz Fernández Salvatierra de la Torre Villanueva del Campo Rodríguez de los Santos";
    for (const [k, v] of Object.entries({
      full_name: name,
      city: "Lima, Perú",
      email:
        i === 1
          ? "test@example.org"
          : "contacto.de.membresia.extra.largo@example.org",
      member_number: "SO-2026-00" + i + "-COM",
    }))
      await page.fill("#editor [name=" + k + "]", v);
    await page.click("#save");
    await page.waitForFunction(
      (n) => document.querySelectorAll("#list a").length === n,
      i,
    );

    await page.locator("#list button").first().click();
    await page.waitForFunction(
      () =>
        document
          .getElementById("contactHint")
          .textContent.includes("Lima, Perú · ") &&
        document
          .getElementById("contactHint")
          .textContent.includes("@example.org"),
    );
    urls.push(await page.locator("#list a").first().getAttribute("href"));
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await save("png", i + ".png");
    await save("pdf", i + ".pdf");
    await page.screenshot({ path: dir + i + "-ui.png", fullPage: true });
  }
  assert.notEqual(...urls);
  await writeFile(dir + "urls.json", JSON.stringify(urls));
  await save("excel", "test.xlsx");
  await save("zip", "test.zip");
  await page.click("#new");
  await page.fill("#editor [name=member_number]", "SO-2026-001-COM");
  await page.fill("#editor [name=full_name]", "Prueba duplicada");
  await page.fill("#editor [name=city]", "Lima");
  await page.fill("#editor [name=email]", "test@example.org");
  await page.setInputFiles("#photo", {
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from(photo, "base64"),
  });
  await page.waitForSelector("#zoom:enabled");
  await page.click("#save");
  await page.waitForSelector("text=Ese número de miembro ya está registrado.");
  execFileSync("python", ["verify.py"], { stdio: "inherit" });
} finally {
  await browser?.close();
  await server.close();
}
