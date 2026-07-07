# Website Content Fetcher

Fetch and extract all content from any business website URL. Works for static sites and JavaScript-rendered (React/Vue/SPA) sites.

## Stack

- Next.js 14 (App Router, TypeScript)
- [cheerio](https://cheerio.js.org/) — parse static HTML
- [Playwright](https://playwright.dev/) — render JS/React sites with Chromium
- Node `crypto` + `fs` — simple disk cache

## Setup

```bash
npm install cheerio playwright
npx playwright install --with-deps chromium
npm run dev
```

## Usage

### Single page (default)

POST to the fetch endpoint with a URL:

```bash
curl -X POST http://localhost:3000/api/fetch \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com"}'
```

### Multi-page crawl

Discover pages from **sitemap.xml** (via `robots.txt` or common paths) plus **internal links** on the homepage. Same domain only, up to 20 pages by default:

```bash
curl -X POST http://localhost:3000/api/fetch \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com","crawl":true,"maxPages":20}'
```

| Field | Default | Notes |
|---|---|---|
| `url` | required | Root URL to start from |
| `crawl` | `false` | Set `true` to fetch multiple pages |
| `maxPages` | `20` | Cap between 1 and 50 |

### Single-page response

```json
{
  "ok": true,
  "renderedWith": "static",
  "title": "Example Domain",
  "textChars": 187,
  "imageCount": 0,
  "hasStructuredData": false,
  "hasScreenshot": false,
  "site": { ... }
}
```

The `site` object contains the full `SiteInfo`: title, meta description, OG tags, JSON-LD, cleaned text, images (up to 12), and an optional full-page screenshot (base64) when rendered dynamically.

### Crawl response

```json
{
  "ok": true,
  "crawl": true,
  "rootUrl": "https://example.com",
  "pageCount": 15,
  "truncated": false,
  "discoveredFrom": { "sitemap": 12, "links": 5 },
  "totalTextChars": 48200,
  "pages": [ { "url": "...", "title": "...", "textChars": 3200, ... } ],
  "site": { "pages": [ /* full SiteInfo per page */ ] }
}
```

## How it works

### Single page

1. **Cache check** — results are cached on disk at `.site-cache/<md5(url)>.json`
2. **Static pass** — fetches HTML and extracts content with cheerio
3. **Dynamic pass** — if text is sparse (< 400 chars) and no images, Playwright renders the page, auto-scrolls for lazy content, and captures a screenshot
4. **Screenshot fallback** — if text is still sparse after rendering, the screenshot is included so a vision model can read the page

### Multi-page crawl

1. Fetches the root page via `getSiteInfo`
2. Discovers URLs from sitemap.xml (robots.txt `Sitemap:` lines, `/sitemap.xml`, sitemap indexes) and internal `<a href>` links on the homepage
3. Merges, dedupes, and caps at `maxPages` (same domain only)
4. Fetches each page sequentially via `getSiteInfo` (per-page disk cache applies)

Crawl mode is slower and may take 1–2 minutes for JS-heavy sites with many pages.

## Deployment notes

- **Static path** (cheerio only) runs anywhere, including Vercel serverless
- **Dynamic path** (Playwright) requires a Node host with Chromium — e.g. Railway, Render, or a VPS. It does **not** work on Vercel serverless.
- **Crawl mode** requires a Node host and benefits from longer request timeouts (up to 120s)

For long-running hosts, call `closeBrowser()` from `lib/siteExtract.ts` on shutdown to close the shared Chromium instance.

## Files

| File | Purpose |
|---|---|
| `lib/siteExtract.ts` | Core fetcher — `getSiteInfo(url)`, `closeBrowser()` |
| `lib/sitemap.ts` | Sitemap discovery and parsing |
| `lib/siteCrawl.ts` | Multi-page crawl — `getSiteCrawl(url, options)` |
| `app/api/fetch/route.ts` | API endpoint (single-page and crawl modes) |
