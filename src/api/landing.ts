import type { AppConfig } from "../config.js";
import { escapeHtml } from "../sanitizer/components.js";

export type SupportedLang = "en" | "ru";
export const SUPPORTED_LANGS: readonly SupportedLang[] = ["en", "ru"] as const;
const RU_COUNTRY_CODES = new Set(["RU", "BY", "KZ", "KG"]);

export interface VisitorLocaleResolution {
  country: string | null;
  language: SupportedLang;
  source: "country" | "accept-language" | "default";
}

/**
 * Extracts a validated uppercase ISO 3166-1 alpha-2 country code from a trusted
 * Cloudflare CF-IPCountry header. Ignores Cloudflare synthetic codes (XX, T1)
 * and malformed inputs. Never reads or returns any raw IP address.
 */
export function parseTrustedCountryHeader(rawHeader: string | string[] | undefined): string | null {
  const value = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!value) return null;
  const trimmed = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(trimmed)) return null;
  if (trimmed === "XX" || trimmed === "T1") return null;
  return trimmed;
}

/**
 * Negotiates en|ru from an HTTP Accept-Language header using RFC 9110 q-values.
 * Returns null if neither en nor ru is present.
 */
export function parseAcceptLanguageHeader(rawHeader: string | string[] | undefined): SupportedLang | null {
  const value = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!value) return null;

  let bestLang: SupportedLang | null = null;
  let bestQ = -1;

  for (const part of value.split(",")) {
    const [rawTag, ...params] = part.trim().split(";");
    const primary = rawTag?.trim().toLowerCase().split("-")[0];
    if (primary !== "en" && primary !== "ru") continue;

    let q = 1;
    for (const p of params) {
      const [k, v] = p.trim().split("=");
      if (k?.trim().toLowerCase() === "q" && v !== undefined) {
        const parsed = Number.parseFloat(v.trim());
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
          q = parsed;
        }
      }
    }
    if (q <= 0) continue;
    if (q > bestQ) {
      bestQ = q;
      bestLang = primary;
    }
  }

  return bestLang;
}

/**
 * Server-side locale resolution for bare GET / and /.well-known/visitor-locale:
 * 1. Trusted Cloudflare CF-IPCountry (RU/BY/KZ/KG -> ru)
 * 2. Accept-Language header (en|ru)
 * 3. Default fallback (en)
 */
export function resolveVisitorLocale(headers: {
  cfIpCountry?: string | string[];
  acceptLanguage?: string | string[];
}): VisitorLocaleResolution {
  const country = parseTrustedCountryHeader(headers.cfIpCountry);
  if (country && RU_COUNTRY_CODES.has(country)) {
    return { country, language: "ru", source: "country" };
  }

  const acceptLang = parseAcceptLanguageHeader(headers.acceptLanguage);
  if (acceptLang) {
    return { country, language: acceptLang, source: "accept-language" };
  }

  return { country, language: "en", source: "default" };
}

interface LandingCopy {
  htmlLang: SupportedLang;
  title: string;
  metaDescription: string;
  badgeBeta: string;
  badgePilot: string;
  brandName: string;
  langNavLabel: string;
  themeToggleLabel: string;
  themeLightLabel: string;
  themeDarkLabel: string;
  heroIntro: string;
  features: readonly string[];
  disclosureAriaLabel: string;
  disclosureHeading: string;
  disclosureBodyHtml: string;
  declineLabel: string;
  footerNotice: string;
  footerStatusLabel: string;
  footerPilotNote: string;
  footerBetaNote: string;
  footerDeclineLabel: string;
  footerRepoLabel: string;
}

const LANDING_COPY: Record<SupportedLang, LandingCopy> = {
  en: {
    htmlLang: "en",
    title: "Pages Arcana — Isolated HTML/CSS Artifact Publishing",
    metaDescription:
      "Pages Arcana — isolated HTML/CSS artifact publishing and rendering service by Arcanada.",
    badgeBeta: "Free Beta",
    badgePilot: "In Development — Internal Pilot",
    brandName: "Pages Arcana",
    langNavLabel: "Language selection",
    themeToggleLabel: "Switch color theme",
    themeLightLabel: "Light",
    themeDarkLabel: "Dark",
    heroIntro:
      "Standalone HTML/CSS publishing and origin-isolated rendering service for dashboards, analytical reports, infographics, and static prototypes created by registered users and their authorized agents.",
    features: [
      "Strict zero-JavaScript HTML/CSS sanitization with curated first-party declarative components",
      "Bounded raster image uploads validated by binary signatures",
      "Private by default with opaque, immediately revocable unlisted links",
      "Dedicated renderer origin isolated from Auth Arcana and administrative sessions"
    ],
    disclosureAriaLabel: "No-Privacy and Analytics Disclosure",
    disclosureHeading: "No Privacy or Confidentiality & Analytics Disclosure",
    disclosureBodyHtml:
      "Using Pages Arcana means accepting the <strong>complete absence of privacy and confidentiality</strong>. Visit analytics and usage data are collected (including via Google Analytics / Google services, which may process and share data with third parties), and hosted content may be read or processed by the platform. This applies to <strong>all pages</strong> &mdash; including private/unlisted pages shared only by link and pages shared with specific Arcanada ecosystem users (contacts/friends). Pages Arcana is a demonstration and showcase platform, not confidential storage. If this does not suit you, do not use the service and delete your materials.",
    declineLabel: "Decline and leave",
    footerNotice:
      "No privacy or confidentiality: analytics (including Google Analytics) and platform content processing apply to all pages, including unlisted and contact-shared pages.",
    footerStatusLabel: "Status",
    footerPilotNote: "Public external uploads remain disabled until internal pilot verification is complete.",
    footerBetaNote: "Free beta is active for registered Arcanada accounts.",
    footerDeclineLabel: "Decline and leave",
    footerRepoLabel: "GitHub Repository"
  },
  ru: {
    htmlLang: "ru",
    title: "Pages Arcana — Изолированная публикация HTML/CSS-артефактов",
    metaDescription:
      "Pages Arcana — сервис изолированной публикации и рендеринга HTML/CSS-артефактов экосистемы Arcanada.",
    badgeBeta: "Бесплатная бета",
    badgePilot: "В разработке — Внутренний пилот",
    brandName: "Pages Arcana",
    langNavLabel: "Выбор языка",
    themeToggleLabel: "Переключить тему оформления",
    themeLightLabel: "Светлая",
    themeDarkLabel: "Тёмная",
    heroIntro:
      "Автономный сервис публикации HTML/CSS и изолированного рендеринга для дашбордов, аналитических отчётов, инфографики и статических прототипов, создаваемых зарегистрированными пользователями и их авторизованными агентами.",
    features: [
      "Строгая очистка HTML/CSS без пользовательского JavaScript с курируемыми декларативными компонентами",
      "Ограниченная загрузка растровых изображений с проверкой бинарных сигнатур",
      "Приватность по умолчанию с непрозрачными, мгновенно отзываемыми ссылками без индексации",
      "Выделенный домен рендерера, изолированный от Auth Arcana и административных сессий"
    ],
    disclosureAriaLabel: "Уведомление об отсутствии приватности и сборе аналитики",
    disclosureHeading: "Отсутствие приватности и сбор аналитики",
    disclosureBodyHtml:
      "Использование Pages Arcana означает согласие с <strong>полным отсутствием приватности и конфиденциальности</strong>. Собираются данные о посещениях и использовании (включая Google Analytics / сервисы Google, которые могут обрабатывать и передавать данные третьим лицам), а размещённый контент может читаться и обрабатываться платформой. Это относится ко <strong>всем страницам</strong> &mdash; включая приватные/неиндексируемые страницы, доступные только по ссылке, и страницы, которыми вы делитесь с конкретными пользователями экосистемы Arcanada (контактами/друзьями). Pages Arcana &mdash; демонстрационная и витринная платформа, а не конфиденциальное хранилище. Если это вам не подходит, не используйте сервис и удалите свои материалы.",
    declineLabel: "Отказаться и уйти",
    footerNotice:
      "Без приватности и конфиденциальности: аналитика (включая Google Analytics) и обработка контента платформой применяются ко всем страницам, включая доступные только по ссылке и расшаренные контактам.",
    footerStatusLabel: "Статус",
    footerPilotNote: "Публичные внешние загрузки отключены до завершения проверки внутреннего пилота.",
    footerBetaNote: "Бесплатная бета доступна для зарегистрированных аккаунтов Arcanada.",
    footerDeclineLabel: "Отказаться и уйти",
    footerRepoLabel: "Репозиторий GitHub"
  }
};

export function buildLandingHtml(config: AppConfig, lang: SupportedLang): string {
  const copy = LANDING_COPY[lang];
  const apiOrigin = config.apiOrigin.replace(/\/+$/, "");
  const badgeText = config.publicBetaUploadsEnabled ? copy.badgeBeta : copy.badgePilot;
  const statusNote = config.publicBetaUploadsEnabled ? copy.footerBetaNote : copy.footerPilotNote;

  const ga4Tag = config.ga4MeasurementId
    ? `  <script async src="https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.ga4MeasurementId)}"></script>\n  <script defer src="/ga-init.js"></script>\n`
    : "";
  const gscMeta = config.gscVerificationToken
    ? `  <meta name="google-site-verification" content="${escapeHtml(config.gscVerificationToken)}">\n`
    : "";

  const canonicalUrl = `${apiOrigin}/${lang}/`;
  const enUrl = `${apiOrigin}/en/`;
  const ruUrl = `${apiOrigin}/ru/`;

  const featureItems = copy.features.map((item) => `      <li>${escapeHtml(item)}</li>`).join("\n");

  return `<!doctype html>
<html lang="${copy.htmlLang}" data-page-lang="${copy.htmlLang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${escapeHtml(copy.metaDescription)}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <link rel="alternate" hreflang="en" href="${escapeHtml(enUrl)}">
  <link rel="alternate" hreflang="ru" href="${escapeHtml(ruUrl)}">
  <link rel="alternate" hreflang="x-default" href="${escapeHtml(enUrl)}">
${gscMeta}  <script src="/site-ui.js"></script>
${ga4Tag}  <title>${escapeHtml(copy.title)}</title>
  <style>
    :root {
      color-scheme: light dark;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --bg-page: #0f172a;
      --bg-card: #1e293b;
      --border-card: #334155;
      --shadow-card: 0 20px 50px rgba(0, 0, 0, 0.35);
      --text-heading: #f8fafc;
      --text-body: #cbd5e1;
      --text-muted: #94a3b8;
      --link-color: #93c5fd;
      --badge-bg: #1d4ed8;
      --badge-text: #eff6ff;
      --control-bg: #0f172a;
      --control-border: #475569;
      --control-text: #e2e8f0;
      --control-active-bg: #1d4ed8;
      --control-active-border: #2563eb;
      --control-active-text: #ffffff;
      --control-hover-bg: #334155;
      --disclosure-bg: #2c1810;
      --disclosure-border: #9a3412;
      --disclosure-accent: #f97316;
      --disclosure-heading: #fed7aa;
      --disclosure-text: #ffedd5;
      --btn-decline-bg: #dc2626;
      --btn-decline-hover: #b91c1c;
      --focus-ring: #60a5fa;
    }
    @media (prefers-color-scheme: light) {
      :root:not([data-theme="dark"]) {
        --bg-page: #f1f5f9;
        --bg-card: #ffffff;
        --border-card: #cbd5e1;
        --shadow-card: 0 18px 40px rgba(15, 23, 42, 0.08);
        --text-heading: #0f172a;
        --text-body: #334155;
        --text-muted: #475569;
        --link-color: #1d4ed8;
        --badge-bg: #1d4ed8;
        --badge-text: #ffffff;
        --control-bg: #f8fafc;
        --control-border: #94a3b8;
        --control-text: #0f172a;
        --control-active-bg: #1d4ed8;
        --control-active-border: #1d4ed8;
        --control-active-text: #ffffff;
        --control-hover-bg: #e2e8f0;
        --disclosure-bg: #fff7ed;
        --disclosure-border: #fb923c;
        --disclosure-accent: #ea580c;
        --disclosure-heading: #9a3412;
        --disclosure-text: #7c2d12;
        --btn-decline-bg: #b91c1c;
        --btn-decline-hover: #991b1b;
        --focus-ring: #1d4ed8;
      }
    }
    :root[data-theme="light"] {
      color-scheme: light;
      --bg-page: #f1f5f9;
      --bg-card: #ffffff;
      --border-card: #cbd5e1;
      --shadow-card: 0 18px 40px rgba(15, 23, 42, 0.08);
      --text-heading: #0f172a;
      --text-body: #334155;
      --text-muted: #475569;
      --link-color: #1d4ed8;
      --badge-bg: #1d4ed8;
      --badge-text: #ffffff;
      --control-bg: #f8fafc;
      --control-border: #94a3b8;
      --control-text: #0f172a;
      --control-active-bg: #1d4ed8;
      --control-active-border: #1d4ed8;
      --control-active-text: #ffffff;
      --control-hover-bg: #e2e8f0;
      --disclosure-bg: #fff7ed;
      --disclosure-border: #fb923c;
      --disclosure-accent: #ea580c;
      --disclosure-heading: #9a3412;
      --disclosure-text: #7c2d12;
      --btn-decline-bg: #b91c1c;
      --btn-decline-hover: #991b1b;
      --focus-ring: #1d4ed8;
    }
    :root[data-theme="dark"] {
      color-scheme: dark;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg-page);
      color: var(--text-body);
      display: grid;
      place-items: center;
      min-height: 100vh;
      padding: 24px;
    }
    main {
      width: 100%;
      max-width: 780px;
      background: var(--bg-card);
      border: 1px solid var(--border-card);
      border-radius: 14px;
      padding: 28px 32px 32px;
      box-shadow: var(--shadow-card);
    }
    header.topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 18px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--border-card);
    }
    .topbar-controls {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .badge {
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      padding: 5px 11px;
      border-radius: 999px;
      background: var(--badge-bg);
      color: var(--badge-text);
    }
    .lang-switch {
      display: inline-flex;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid var(--control-border);
      background: var(--control-bg);
    }
    .lang-switch a {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 40px;
      min-height: 36px;
      padding: 6px 12px;
      font-size: 13px;
      font-weight: 600;
      color: var(--control-text);
      text-decoration: none;
    }
    .lang-switch a:hover {
      background: var(--control-hover-bg);
      text-decoration: none;
    }
    .lang-switch a[aria-current="page"] {
      background: var(--control-active-bg);
      color: var(--control-active-text);
    }
    .theme-toggle {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
      padding: 6px 12px;
      border-radius: 8px;
      border: 1px solid var(--control-border);
      background: var(--control-bg);
      color: var(--control-text);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .theme-toggle:hover {
      background: var(--control-hover-bg);
    }
    .lang-switch a:focus-visible,
    .theme-toggle:focus-visible,
    .btn-decline:focus-visible,
    a:focus-visible {
      outline: 2px solid var(--focus-ring);
      outline-offset: 2px;
    }
    h1 { margin: 0 0 12px; font-size: 28px; color: var(--text-heading); }
    h2 { margin: 0 0 10px; font-size: 16px; color: var(--disclosure-heading); }
    p { line-height: 1.6; color: var(--text-body); margin: 0 0 14px; }
    ul { margin: 0 0 20px; padding-left: 20px; color: var(--text-body); line-height: 1.7; }
    .disclosure {
      margin: 22px 0;
      padding: 18px 20px;
      border-radius: 10px;
      background: var(--disclosure-bg);
      border: 1px solid var(--disclosure-border);
      border-left: 4px solid var(--disclosure-accent);
    }
    .disclosure p { font-size: 14px; color: var(--disclosure-text); margin: 0 0 12px; }
    .disclosure-actions { margin-top: 14px; display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
    .btn-decline {
      display: inline-flex;
      align-items: center;
      min-height: 40px;
      padding: 10px 16px;
      border-radius: 8px;
      background: var(--btn-decline-bg);
      color: #ffffff !important;
      font-weight: 600;
      font-size: 14px;
      text-decoration: none;
    }
    .btn-decline:hover { background: var(--btn-decline-hover); text-decoration: none; }
    footer.meta {
      font-size: 13px;
      color: var(--text-muted);
      border-top: 1px solid var(--border-card);
      padding-top: 16px;
      margin-top: 20px;
    }
    footer.meta p { font-size: 12px; color: var(--text-muted); margin: 0 0 8px; }
    a { color: var(--link-color); text-decoration: none; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <main>
    <header class="topbar">
      <span class="badge">${escapeHtml(badgeText)}</span>
      <div class="topbar-controls">
        <nav class="lang-switch" aria-label="${escapeHtml(copy.langNavLabel)}">
          <a href="/en/" data-lang-switch="en"${lang === "en" ? ' aria-current="page"' : ""}>EN</a>
          <a href="/ru/" data-lang-switch="ru"${lang === "ru" ? ' aria-current="page"' : ""}>RU</a>
        </nav>
        <button
          type="button"
          class="theme-toggle"
          data-theme-toggle
          data-label-light="${escapeHtml(copy.themeLightLabel)}"
          data-label-dark="${escapeHtml(copy.themeDarkLabel)}"
          aria-label="${escapeHtml(copy.themeToggleLabel)}"
          aria-pressed="false"
        >
          <span data-theme-icon aria-hidden="true">&#9680;</span>
          <span data-theme-text>${escapeHtml(copy.themeDarkLabel)}</span>
        </button>
      </div>
    </header>

    <h1>${escapeHtml(copy.brandName)}</h1>
    <p>${escapeHtml(copy.heroIntro)}</p>
    <ul>
${featureItems}
    </ul>

    <section class="disclosure" role="region" aria-label="${escapeHtml(copy.disclosureAriaLabel)}">
      <h2>${escapeHtml(copy.disclosureHeading)}</h2>
      <p>${copy.disclosureBodyHtml}</p>
      <div class="disclosure-actions">
        <a class="btn-decline" href="/decline">${escapeHtml(copy.declineLabel)}</a>
      </div>
    </section>

    <footer class="meta">
      <p>${escapeHtml(copy.footerNotice)}</p>
      <p>
        ${escapeHtml(copy.footerStatusLabel)}: <strong>${escapeHtml(badgeText)}</strong> &middot; ${escapeHtml(statusNote)}
        &middot; <a href="/decline">${escapeHtml(copy.footerDeclineLabel)}</a>
        &middot; <a href="https://arcanada.ai/${lang}/">arcanada.ai</a>
        &middot; <a href="https://github.com/Arcanada-one/pages-arcana">${escapeHtml(copy.footerRepoLabel)}</a>
      </p>
    </footer>
  </main>
</body>
</html>`;
}

/**
 * First-party synchronous anti-FOUC & UI control script served at /site-ui.js.
 * - Whitelists localStorage values (theme: light|dark, lang: en|ru)
 * - Never writes URL, query, or referrer into the DOM
 * - Sets no cookies
 */
export function buildSiteUiScript(): string {
  return `(function () {
  "use strict";
  var THEME_KEY = "pages_arcana_theme";
  var LANG_KEY = "pages_arcana_lang";
  var root = document.documentElement;

  function safeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_e) {
      return null;
    }
  }

  function safeSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_e) {
      // Ignore storage quota/privacy-mode errors
    }
  }

  function systemTheme() {
    try {
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    } catch (_e) {
      return "dark";
    }
  }

  function resolveTheme() {
    var saved = safeGet(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
    return systemTheme();
  }

  function applyTheme(theme) {
    var safeTheme = theme === "light" ? "light" : "dark";
    root.setAttribute("data-theme", safeTheme);
    root.style.colorScheme = safeTheme;
    updateThemeButton(safeTheme);
  }

  function updateThemeButton(theme) {
    var btn = document.querySelector("[data-theme-toggle]");
    if (!btn) return;
    var isLight = theme === "light";
    var lightLabel = btn.getAttribute("data-label-light") || "Light";
    var darkLabel = btn.getAttribute("data-label-dark") || "Dark";
    var textEl = btn.querySelector("[data-theme-text]");
    var iconEl = btn.querySelector("[data-theme-icon]");
    if (textEl) textEl.textContent = isLight ? lightLabel : darkLabel;
    if (iconEl) iconEl.textContent = isLight ? "\\u2600" : "\\u263E";
    btn.setAttribute("aria-pressed", isLight ? "true" : "false");
  }

  // Apply theme immediately in <head> before paint to prevent FOUC
  var initialTheme = resolveTheme();
  root.setAttribute("data-theme", initialTheme);
  root.style.colorScheme = initialTheme;

  function bindControls() {
    updateThemeButton(root.getAttribute("data-theme") || initialTheme);

    var btn = document.querySelector("[data-theme-toggle]");
    if (btn) {
      btn.addEventListener("click", function () {
        var current = root.getAttribute("data-theme") === "light" ? "light" : "dark";
        var next = current === "light" ? "dark" : "light";
        safeSet(THEME_KEY, next);
        applyTheme(next);
      });
    }

    var langLinks = document.querySelectorAll("[data-lang-switch]");
    for (var i = 0; i < langLinks.length; i++) {
      langLinks[i].addEventListener("click", function (ev) {
        var target = ev.currentTarget && ev.currentTarget.getAttribute("data-lang-switch");
        if (target === "en" || target === "ru") {
          safeSet(LANG_KEY, target);
        }
      });
    }

    try {
      var mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)");
      if (mq && typeof mq.addEventListener === "function") {
        mq.addEventListener("change", function () {
          var saved = safeGet(THEME_KEY);
          if (saved !== "light" && saved !== "dark") {
            applyTheme(systemTheme());
          }
        });
      }
    } catch (_e) {
      // Ignore matchMedia listener errors
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindControls);
  } else {
    bindControls();
  }
})();
`;
}
