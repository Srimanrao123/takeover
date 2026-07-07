import * as cheerio from "cheerio";
import { discoverSitemapUrls } from "@/lib/sitemap";
import { getSiteInfo, SiteInfo, USER_AGENT } from "@/lib/siteExtract";
import {
  getOrigin,
  isCrawlableUrl,
  isSameOrigin,
  normalizePageUrl,
} from "@/lib/urlUtils";

export type SiteCrawlResult = {
  rootUrl: string;
  pages: SiteInfo[];
  pageCount: number;
  truncated: boolean;
  discoveredFrom: {
    sitemap: number;
    links: number;
  };
};

function normalizeInputUrl(url: string): string {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

async function fetchPageHtml(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      redirect: "follow",
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

export async function extractInternalLinks(rootUrl: string): Promise<string[]> {
  try {
    const origin = getOrigin(rootUrl);
    const html = await fetchPageHtml(rootUrl);
    if (!html) return [];

    const $ = cheerio.load(html);
    const urlSet = new Set<string>();

    $("a[href]").each((_, el) => {
      const href = $(el).attr("href");
      if (!href) return;
      try {
        const absolute = new URL(href, rootUrl).href;
        if (!isSameOrigin(absolute, origin)) return;
        if (!isCrawlableUrl(absolute)) return;
        urlSet.add(normalizePageUrl(absolute));
      } catch {
        // skip invalid URLs
      }
    });

    return Array.from(urlSet);
  } catch {
    return [];
  }
}

function mergeUrls(
  rootUrl: string,
  sitemapUrls: string[],
  linkUrls: string[],
  maxPages: number
): { urls: string[]; truncated: boolean } {
  const normalizedRoot = normalizePageUrl(rootUrl);
  const seen = new Set<string>();
  const merged: string[] = [];

  const add = (url: string) => {
    const normalized = normalizePageUrl(url);
    if (seen.has(normalized)) return;
    seen.add(normalized);
    merged.push(normalized);
  };

  add(normalizedRoot);
  for (const u of sitemapUrls) add(u);
  for (const u of linkUrls) add(u);

  const truncated = merged.length > maxPages;
  return { urls: merged.slice(0, maxPages), truncated };
}

export async function getSiteCrawl(
  url: string,
  options?: { maxPages?: number }
): Promise<SiteCrawlResult> {
  const rootUrl = normalizeInputUrl(url);
  const maxPages = Math.min(Math.max(options?.maxPages ?? 20, 1), 50);

  const emptyResult: SiteCrawlResult = {
    rootUrl,
    pages: [],
    pageCount: 0,
    truncated: false,
    discoveredFrom: { sitemap: 0, links: 0 },
  };

  try {
    const [rootPage, sitemapUrls, linkUrls] = await Promise.all([
      getSiteInfo(rootUrl),
      discoverSitemapUrls(rootUrl),
      extractInternalLinks(rootUrl),
    ]);

    const { urls, truncated } = mergeUrls(
      rootUrl,
      sitemapUrls,
      linkUrls,
      maxPages
    );

    const pages: SiteInfo[] = [rootPage];
    const normalizedRoot = normalizePageUrl(rootUrl);

    for (const pageUrl of urls) {
      if (normalizePageUrl(pageUrl) === normalizedRoot) continue;
      const page = await getSiteInfo(pageUrl);
      pages.push(page);
    }

    return {
      rootUrl,
      pages,
      pageCount: pages.length,
      truncated,
      discoveredFrom: {
        sitemap: sitemapUrls.length,
        links: linkUrls.length,
      },
    };
  } catch {
    const rootPage = await getSiteInfo(rootUrl);
    return {
      ...emptyResult,
      pages: rootPage.url ? [rootPage] : [],
      pageCount: rootPage.url ? 1 : 0,
    };
  }
}
