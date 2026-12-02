/**
 * Build the department training manuals.
 *
 *   node scripts/manuals/build.mjs                  # all departments
 *   node scripts/manuals/build.mjs china-warehouse  # one
 *
 * Screenshots must exist first — run scripts/manuals/capture.mjs against a
 * running server. The HTML references them relatively, so the PDF is printed
 * from inside docs/manuals and Chrome resolves them off disk.
 */

import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { renderManual } from "./template.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const OUT = join(ROOT, "docs", "manuals");

/**
 * What each guide is called as a file: the company, the desk, the language it is written in. These are the
 * names the guides are sent under, so they say what they are (owner, 2 Dec 2026: "name them full").
 */
const FILE_NAMES = {
  admin: "TargetExpress-Guide-Admin-Chinese",
  "admin-en": "TargetExpress-Guide-Admin-English",
  "china-warehouse": "TargetExpress-Guide-China-Warehouse-Chinese",
  "china-warehouse-en": "TargetExpress-Guide-China-Warehouse-English",
  "dar-warehouse": "TargetExpress-Guide-Dar-Warehouse-English-Swahili",
  finance: "TargetExpress-Guide-Finance-English-Swahili",
  support: "TargetExpress-Guide-Customer-Care-English-Swahili",
};

// "-en" is the English edition of a guide whose main edition is Chinese: same content, English only.
const DEPARTMENTS = ["china-warehouse", "china-warehouse-en", "dar-warehouse", "finance", "support", "admin", "admin-en"];

const CHROME =
  process.env.CHROME_PATH ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

// Outside the repo and thrown away each run: a profile left behind by a killed
// Chrome makes the next launch hang rather than print.
const PROFILE = join(tmpdir(), "tx-manuals-chrome");

async function printToPdf(htmlPath, pdfPath) {
  await rm(pdfPath, { force: true });
  return new Promise((resolve, reject) => {
    const child = spawn(
      CHROME,
      [
        "--headless", "--disable-gpu", "--no-sandbox", "--no-first-run",
        "--disable-extensions",
        `--user-data-dir=${PROFILE}`,
        "--no-pdf-header-footer",
        // Generous: a manual carries 30-odd full-page screenshots and Chrome
        // has to decode every one before it can lay the first page out.
        "--virtual-time-budget=60000",
        `--print-to-pdf=${pdfPath}`,
        pathToFileURL(htmlPath).href,
      ],
      { stdio: "ignore", detached: true }
    );
    const stop = () => {
      try { process.kill(-child.pid, "SIGKILL"); } catch {}
    };
    const started = Date.now();
    const tick = setInterval(() => {
      if (existsSync(pdfPath)) {
        clearInterval(tick);
        setTimeout(() => { stop(); resolve(); }, 2500);
      } else if (Date.now() - started > 180_000) {
        clearInterval(tick);
        stop();
        reject(new Error(`Chrome produced no PDF for ${htmlPath}`));
      }
    }, 400);
    child.on("error", (e) => { clearInterval(tick); stop(); reject(e); });
  });
}

async function inspect(pdfPath) {
  const buf = await readFile(pdfPath);
  const raw = buf.toString("latin1");
  const pages = (raw.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  const box = raw.match(/\/MediaBox\s*\[([^\]]+)\]/);
  let size = "?";
  if (box) {
    const [, , w, h] = box[1].trim().split(/\s+/).map(Number);
    size = `${Math.round((w / 72) * 25.4)}x${Math.round((h / 72) * 25.4)}mm`;
  }
  // A manual whose second language is Chinese must embed a CJK face. Chrome
  // will happily lay out Chinese it cannot draw and print blank space where
  // the characters belong — the HTML looks perfect and the PDF is unreadable,
  // which is exactly how this shipped once. Checking the font table is the
  // only place the failure is visible.
  const cjkFonts = new Set(
    (raw.match(/BaseFont\s*\/[A-Za-z0-9+#.-]*(?:Heiti|Songti|PingFang|Hiragino|Noto\w*CJK)[A-Za-z0-9+#.-]*/g) ?? [])
      // Chrome emits one subset per page ("EAAAAA+STHeitiSC-Light"); the six-letter
      // tag is noise here, the family is the thing being asserted.
      .map((m) => m.split("/").pop().replace(/^[A-Z]{6}\+/, "")),
  );
  return { pages, size, mb: (buf.length / 1024 / 1024).toFixed(1), cjkFonts };
}

const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const targets = wanted.length ? wanted : DEPARTMENTS;

const failures = [];

await mkdir(OUT, { recursive: true });
await rm(PROFILE, { recursive: true, force: true });

for (const slug of targets) {
  const english = slug.endsWith("-en");
  const { default: loaded } = await import(`./content/${slug.replace(/-en$/, "")}.mjs`);
  const manual = english ? { ...loaded, lang: "en", languages: "English", contentsAlt: undefined } : loaded;
  const htmlPath = join(OUT, `${slug}.html`);
  const pdfPath = join(OUT, `${FILE_NAMES[slug]}.pdf`);

  await writeFile(htmlPath, renderManual(manual, `shots/${slug}`), "utf8");
  await printToPdf(htmlPath, pdfPath);

  const { pages, size, mb, cjkFonts } = await inspect(pdfPath);

  const html = await readFile(htmlPath, "utf8");
  const needsCjk = /[㐀-鿿]/.test(html);

  /*
    A single-language manual has to be checked for the language it is NOT in.

    Counting Latin characters would be useless — a Chinese manual is full of
    legitimate Latin: tracking numbers, route paths, the brand, and Tanzanian
    customer names. What does not belong is English PROSE, and prose gives
    itself away by running several words together. Three or more consecutive
    Latin words that are not a known identifier is a sentence somebody forgot
    to translate.
  */
  if (manual.lang === "zh") {
    const prose = html
      .replace(/<style[\s\S]*?<\/style>/g, "")
      .replace(/<[^>]+>/g, " ")
      .match(/[A-Za-z][A-Za-z'’-]*(?:[ ]+[A-Za-z][A-Za-z'’-]*){2,}/g);
    const KEEP = /^(Target Express|Express Air Cargo|Air Cargo|Staff Training Manual)$/;
    const leaks = [...new Set((prose ?? []).map((s) => s.trim()))].filter(
      (s) => !KEEP.test(s),
    );
    if (leaks.length) {
      console.error(
        `\n${slug}: ${leaks.length} English phrase(s) in a Chinese-only manual:`,
      );
      for (const l of leaks.slice(0, 12)) console.error(`   ${JSON.stringify(l)}`);
      if (leaks.length > 12) console.error(`   …and ${leaks.length - 12} more`);
      failures.push(slug);
    }
  }
  const note = needsCjk ? `  cjk:${[...cjkFonts].join(",") || "NONE"}` : "";
  console.log(
    `${slug.padEnd(17)} ${String(pages).padStart(3)} pages  ${size}  ${mb}MB${note}`,
  );

  if (needsCjk && cjkFonts.size === 0) {
    console.error(
      `\n${slug}: the manual contains Chinese but the PDF embeds no CJK font, ` +
        `so those characters print blank.\n` +
        `Check the @font-face src list in template.mjs against the fonts on ` +
        `this machine — note macOS hides ".PingFang SC" from font matching.\n`,
    );
    failures.push(slug);
  }
}

if (failures.length) process.exit(1);
