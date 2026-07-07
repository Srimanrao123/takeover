import { getSiteCrawl } from "@/lib/siteCrawl";
import { getSiteInfo } from "@/lib/siteExtract";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const url = body?.url;
    const crawl = body?.crawl === true;
    const maxPages =
      typeof body?.maxPages === "number"
        ? Math.min(Math.max(body.maxPages, 1), 50)
        : 20;

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "url is required" }, { status: 400 });
    }

    if (crawl) {
      const result = await getSiteCrawl(url, { maxPages });
      const totalTextChars = result.pages.reduce((sum, p) => sum + p.text.length, 0);

      return NextResponse.json({
        ok: true,
        crawl: true,
        rootUrl: result.rootUrl,
        pageCount: result.pageCount,
        truncated: result.truncated,
        discoveredFrom: result.discoveredFrom,
        totalTextChars,
        pages: result.pages.map((p) => ({
          url: p.url,
          title: p.title,
          textChars: p.text.length,
          imageCount: p.images.length,
          renderedWith: p.renderedWith,
          hasScreenshot: !!p.screenshotB64,
          hasStructuredData: p.jsonld.length > 0,
        })),
        site: { pages: result.pages },
      });
    }

    const site = await getSiteInfo(url);

    return NextResponse.json({
      ok: true,
      renderedWith: site.renderedWith,
      title: site.title,
      textChars: site.text.length,
      imageCount: site.images.length,
      hasStructuredData: site.jsonld.length > 0,
      hasScreenshot: !!site.screenshotB64,
      site,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
