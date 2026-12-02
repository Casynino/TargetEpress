/**
 * Look at what the build printed, before anybody opens a PDF.
 *
 *   node scripts/manuals/check-pages.mjs [department ...]
 *
 * For each manual's HTML (docs/manuals/<name>.html) this reports
 *   - pages whose content runs into (or past) the footer, which the fixed A4 page then hides;
 *   - every screenshot a page names that is missing or is the app's 404 page.
 * and writes, to a scratch folder given by CHECK_OUT, a picture of every pinned figure (numbered
 * callouts on a screenshot) and of the first page of each manual, so that a screen that changed
 * under its pins can be seen and the pins moved.
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const MANUALS = join(ROOT, "docs", "manuals");
const OUT = process.env.CHECK_OUT || join(ROOT, ".manual-check");
mkdirSync(OUT, { recursive: true });
const require = createRequire(join(ROOT, "package.json"));
const puppeteer = require("puppeteer-core");

const all = ["china-warehouse", "china-warehouse-en", "dar-warehouse", "finance", "support", "admin", "admin-en"];
const want = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const targets = want.length ? want : all;

const browser = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: "new",
  args: ["--allow-file-access-from-files"],
});

let bad = 0;
for (const slug of targets) {
  const file = join(MANUALS, `${slug}.html`);
  if (!existsSync(file)) { console.log(slug, "no html"); continue; }
  const page = await browser.newPage();
  await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(file).href, { waitUntil: "networkidle0", timeout: 120000 });
  await page.evaluate(() => document.fonts.ready);

  // 1. content that runs into the footer
  const over = await page.evaluate(() =>
    [...document.querySelectorAll(".page:not(.cover):not(.divider)")]
      .map((p) => {
        const foot = p.querySelector(".foot");
        if (!foot) return null;
        const limit = foot.getBoundingClientRect().top;
        const parts = [...p.children].filter((c) => c !== foot);
        const lowest = Math.max(0, ...parts.map((e) => e.getBoundingClientRect().bottom));
        const all = [...document.querySelectorAll(".page")];
        const into = Math.round(lowest - limit), spill = p.scrollHeight - p.clientHeight;
        return into > 2 || spill > 30 ? `${all.indexOf(p) + 1} (${into}px into the footer, ${spill}px past the page)` : null;
      })
      .filter(Boolean),
  );

  // 2. screenshots that are missing, or that are the app's own "page not found"
  const dir = join(MANUALS, "shots", slug);
  const named = await page.evaluate(() => [...document.querySelectorAll(".figure img")].map((i) => i.getAttribute("src")));
  const missing = [...new Set(named)].filter((s) => !existsSync(join(MANUALS, s)));
  let manifest = {};
  try { manifest = JSON.parse(readFileSync(join(MANUALS, "shots", "manifest.json"), "utf8"))[slug] ?? {}; } catch {}
  const notFound = (manifest.shots ?? []).filter((s) => /could not find|找不到|not found|404/i.test(s.title)).map((s) => `${s.name} (${s.route})`);

  console.log(slug.padEnd(16), `${await page.$$eval(".page", (p) => p.length)} pages`, over.length ? `OVERFLOW on pages ${over.join(",")}` : "fits", missing.length ? `MISSING ${missing.join(",")}` : "", notFound.length ? `404: ${notFound.join(", ")}` : "");
  if (over.length || missing.length || notFound.length) bad++;

  // 3. the pinned figures, one picture each
  const figs = await page.$$(".figure:has(.pin)");
  for (let i = 0; i < figs.length; i++) await figs[i].screenshot({ path: join(OUT, `${slug}-pins-${i + 1}.png`) });
  const first = await page.$(".page");
  await first.screenshot({ path: join(OUT, `${slug}-cover.png`) });
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
