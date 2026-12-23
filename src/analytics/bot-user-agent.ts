const BOT_UA_PATTERN =
  /(telegrambot|twitterbot|linkedinbot|slackbot|discordbot|whatsapp|facebookexternalhit|facebot|googlebot|bingbot|yandexbot|baiduspider|duckduckbot|applebot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|oai-searchbot|perplexitybot|content-brain|headlesschrome|playwright|puppeteer|lighthouse|uptime|pingdom|statuscake|curl\/|wget\/|python-urllib|python-requests|go-http-client|httpie|\bbot\b|\bcrawler\b|\bspider\b)/i;

/** Keeps bots and link-preview crawlers out of the first-party view counter. */
export function isBotUserAgent(userAgent?: string): boolean {
  if (!userAgent) return false;
  return BOT_UA_PATTERN.test(userAgent);
}
