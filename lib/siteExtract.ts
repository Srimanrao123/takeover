import * as cheerio from "cheerio";
import { createHash } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import { join } from "path";
import { Browser, chromium, Page } from "playwright";

export const USER_AGENT = "Mozilla/5.0 (compatible; GhostBot/1.0)";
const CACHE_DIR = ".site-cache";

export type SiteInfo = {
  url: string;
  title: string;
  metaDescription: string;
  ogTags: Record<string, string>;
  jsonld: any[];
  text: string;
  images: string[];
  screenshotB64?: string;
  renderedWith: "static" | "dynamic";
};

let browser: Browser | null = null;

function emptySiteInfo(url: string): SiteInfo {
  return {
    url,
    title: "",
    metaDescription: "",
    ogTags: {},
    jsonld: [],
    text: "",
    images: [],
    renderedWith: "static",
  };
}

function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

function getCachePath(url: string): string {
  const key = createHash("md5").update(url).digest("hex");
  return join(CACHE_DIR, `${key}.json`);
}

async function readCache(url: string): Promise<SiteInfo | null> {
  try {
    const data = await readFile(getCachePath(url), "utf-8");
    return JSON.parse(data) as SiteInfo;
  } catch {
    return null;
  }
}

async function writeCache(url: string, info: SiteInfo): Promise<void> {
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(getCachePath(url), JSON.stringify(info), "utf-8");
}

function resolveImageUrl(src: string, baseUrl: string): string | null {
  if (!src || src.startsWith("data:")) return null;
  try {
    return new URL(src, baseUrl).href;
  } catch {
    return null;
  }
}

function extractFromHtml(
  html: string,
  baseUrl: string
): Omit<SiteInfo, "url" | "renderedWith" | "screenshotB64"> {
  const $ = cheerio.load(html);

  $("script, style, noscript, svg, iframe").remove();

  const title = $("title").first().text().trim();

  const ogTags: Record<string, string> = {};
  $('meta[property^="og:"]').each((_, el) => {
    const property = $(el).attr("property");
    const content = $(el).attr("content");
    if (property && content) ogTags[property] = content;
  });
  $('meta[name^="twitter:"]').each((_, el) => {
    const name = $(el).attr("name");
    const content = $(el).attr("content");
    if (name && content) ogTags[name] = content;
  });

  let metaDescription =
    $('meta[name="description"]').attr("content")?.trim() || "";
  if (!metaDescription && ogTags["og:description"]) {
    metaDescription = ogTags["og:description"];
  }

  const jsonld: any[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html();
    if (!raw) return;
    try {
      jsonld.push(JSON.parse(raw));
    } catch {
      // ignore parse errors
    }
  });

  const text = $("body").text().replace(/\s+/g, " ").trim();

  const imageSet = new Set<string>();

  $("img").each((_, el) => {
    const src = $(el).attr("src");
    const dataSrc = $(el).attr("data-src");
    for (const candidate of [src, dataSrc]) {
      const resolved = candidate ? resolveImageUrl(candidate, baseUrl) : null;
      if (resolved) imageSet.add(resolved);
    }
  });

  const ogImage = ogTags["og:image"];
  if (ogImage) {
    const resolved = resolveImageUrl(ogImage, baseUrl);
    if (resolved) imageSet.add(resolved);
  }

  const images = Array.from(imageSet).slice(0, 12);

  return { title, metaDescription, ogTags, jsonld, text, images };
}

async function getBrowser(): Promise<Browser> {
  if (!browser) {
    browser = await chromium.launch({ args: ["--no-sandbox"] });
  }
  return browser;
}

export async function closeBrowser(): Promise<void> {
  if (browser) {
    await browser.close();
    browser = null;
  }
}

export async function autoScroll(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      let totalHeight = 0;
      const distance = 500;
      const timer = setInterval(() => {
        const scrollHeight = document.body.scrollHeight;
        window.scrollBy(0, distance);
        totalHeight += distance;
        if (totalHeight >= scrollHeight) {
          clearInterval(timer);
          resolve();
        }
      }, 200);
    });
  });
}

async function staticPass(
  url: string
): Promise<Omit<SiteInfo, "url" | "renderedWith" | "screenshotB64">> {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    redirect: "follow",
  });
  const html = await response.text();
  return extractFromHtml(html, url);
}

async function dynamicPass(
  url: string
): Promise<{
  extracted: Omit<SiteInfo, "url" | "renderedWith" | "screenshotB64">;
  screenshotB64: string;
}> {
  const b = await getBrowser();
  const page = await b.newPage();
  try {
    await page.setExtraHTTPHeaders({ "User-Agent": USER_AGENT });
    await page.goto(url, { waitUntil: "networkidle", timeout: 20000 });
    await autoScroll(page);
    const html = await page.content();
    const extracted = extractFromHtml(html, url);
    const screenshot = await page.screenshot({ fullPage: true });
    const screenshotB64 = screenshot.toString("base64");
    return { extracted, screenshotB64 };
  } finally {
    await page.close();
  }
}

export async function getSiteInfo(url: string): Promise<SiteInfo> {
  const normalized = normalizeUrl(url);

  try {
    const cached = await readCache(normalized);
    if (cached) return cached;

    const staticData = await staticPass(normalized);
    let result: SiteInfo = {
      url: normalized,
      ...staticData,
      renderedWith: "static",
    };

    if (result.text.length < 400 && result.images.length === 0) {
      const { extracted, screenshotB64 } = await dynamicPass(normalized);
      result = {
        url: normalized,
        ...extracted,
        screenshotB64,
        renderedWith: "dynamic",
      };
    }

    await writeCache(normalized, result);
    return result;
  } catch {
    return emptySiteInfo(normalized);
  }
}
