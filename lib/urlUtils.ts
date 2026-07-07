const SKIP_EXTENSIONS =
  /\.(pdf|jpg|jpeg|png|gif|webp|svg|zip|tar|gz|rar|mp4|mp3|avi|mov|wmv|xml|css|js|ico|woff2?|ttf|eot)$/i;

export function getOrigin(url: string): string {
  return new URL(url).origin;
}

export function normalizePageUrl(url: string): string {
  const parsed = new URL(url);
  parsed.hash = "";
  let normalized = parsed.href;
  if (normalized.endsWith("/") && parsed.pathname !== "/") {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

export function isSameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

export function isCrawlableUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    if (SKIP_EXTENSIONS.test(parsed.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}
