import type { AppConfig } from "../config.js";
import { escapeHtml } from "../sanitizer/components.js";

export type SupportedLang = "en" | "ru" | "zh-Hans";
export const SUPPORTED_LANGS: readonly SupportedLang[] = ["en", "ru", "zh-Hans"] as const;
const RU_COUNTRY_CODES = new Set(["RU", "BY", "KZ", "KG"]);
const ZH_COUNTRY_CODES = new Set(["CN", "TW", "HK", "MO", "SG"]);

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
 * Negotiates en|ru|zh-Hans from an HTTP Accept-Language header using RFC 9110 q-values.
 * Maps any zh* tag (zh, zh-CN, zh-Hans, zh-TW, zh-HK, zh-SG) to zh-Hans.
 * Returns null if none of en, ru, or zh is present.
 */
export function parseAcceptLanguageHeader(rawHeader: string | string[] | undefined): SupportedLang | null {
  const value = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!value) return null;

  let bestLang: SupportedLang | null = null;
  let bestQ = -1;

  for (const part of value.split(",")) {
    const [rawTag, ...params] = part.trim().split(";");
    const primary = rawTag?.trim().toLowerCase().split("-")[0];
    let matched: SupportedLang | null = null;
    if (primary === "en") matched = "en";
    else if (primary === "ru") matched = "ru";
    else if (primary === "zh") matched = "zh-Hans";
    if (!matched) continue;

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
      bestLang = matched;
    }
  }

  return bestLang;
}

/**
 * Server-side locale resolution for bare GET / and /.well-known/visitor-locale:
 * 1. Trusted Cloudflare CF-IPCountry (CN/TW/HK/MO/SG -> zh-Hans, RU/BY/KZ/KG -> ru)
 * 2. Accept-Language header (zh* -> zh-Hans, ru* -> ru, en* -> en)
 * 3. Default fallback (en)
 */
export function resolveVisitorLocale(headers: {
  cfIpCountry?: string | string[];
  acceptLanguage?: string | string[];
}): VisitorLocaleResolution {
  const country = parseTrustedCountryHeader(headers.cfIpCountry);
  if (country && ZH_COUNTRY_CODES.has(country)) {
    return { country, language: "zh-Hans", source: "country" };
  }
  if (country && RU_COUNTRY_CODES.has(country)) {
    return { country, language: "ru", source: "country" };
  }

  const acceptLang = parseAcceptLanguageHeader(headers.acceptLanguage);
  if (acceptLang) {
    return { country, language: acceptLang, source: "accept-language" };
  }

  return { country, language: "en", source: "default" };
}

interface ArchetypeItem {
  id: string;
  title: string;
  description: string;
  tag: string;
}

interface ComponentItem {
  tag: string;
  attrs: string;
  description: string;
}

interface SecurityItem {
  title: string;
  description: string;
}

interface LimitItem {
  label: string;
  value: string;
}

interface LandingCopy {
  htmlLang: SupportedLang;
  title: string;
  metaDescription: string;
  skipToContent: string;
  brandName: string;
  badgeBeta: string;
  badgePilot: string;
  navAriaLabel: string;
  navOverview: string;
  navHowToUse: string;
  navComponents: string;
  navSecurity: string;
  langNavLabel: string;
  themeToggleLabel: string;
  themeLightLabel: string;
  themeDarkLabel: string;
  heroHeading: string;
  heroLead: string;
  heroCtaPrimary: string;
  heroCtaSecondary: string;
  archLabel: string;
  archStep1Title: string;
  archStep1Host: string;
  archStep1Desc: string;
  archArrow1: string;
  archStep2Title: string;
  archStep2Host: string;
  archStep2Desc: string;
  archArrow2: string;
  archStep3Title: string;
  archStep3Host: string;
  archStep3Desc: string;
  archetypesHeading: string;
  archetypesDesc: string;
  archetypes: readonly ArchetypeItem[];
  howToHeading: string;
  howToDesc: string;
  tabListLabel: string;
  tabHttpLabel: string;
  tabMcpLabel: string;
  httpIntro: string;
  httpCreateTitle: string;
  httpShareTitle: string;
  httpRevokeTitle: string;
  mcpIntro: string;
  mcpPackageTitle: string;
  mcpToolsTitle: string;
  componentsHeading: string;
  componentsDesc: string;
  components: readonly ComponentItem[];
  previewLabel: string;
  previewPill: string;
  previewMetrics: readonly { label: string; value: string; delta: string }[];
  securityHeading: string;
  securityDesc: string;
  securityItems: readonly SecurityItem[];
  limitsHeading: string;
  limits: readonly LimitItem[];
  disclosureAriaLabel: string;
  disclosureHeading: string;
  disclosureBodyHtml: string;
  declineLabel: string;
  consentHeading: string;
  consentBody: string;
  consentAccept: string;
  consentReject: string;
  consentSettings: string;
  consentError: string;
  footerTagline: string;
  footerSlogan: string;
  footerLinksHeading: string;
  footerEcosystemLabel: string;
  footerRepoLabel: string;
  footerStatusHeading: string;
  footerPilotNote: string;
  footerBetaNote: string;
  footerNotice: string;
  footerDeclineLabel: string;
  footerLabLine: string;
  footerOperator: string;
}

const LANDING_COPY: Record<SupportedLang, LandingCopy> = {
  en: {
    htmlLang: "en",
    title: "Pages Arcana — Isolated HTML/CSS Artifact Publishing",
    metaDescription:
      "Pages Arcana — standalone HTML/CSS artifact publishing and origin-isolated rendering service for AI agents and applications by Arcanada.",
    skipToContent: "Skip to main content",
    brandName: "Pages Arcana",
    badgeBeta: "Free Beta",
    badgePilot: "In Development — Internal Pilot",
    navAriaLabel: "Primary navigation",
    navOverview: "Overview",
    navHowToUse: "How to use",
    navComponents: "Components",
    navSecurity: "Security",
    langNavLabel: "Language selection",
    themeToggleLabel: "Switch color theme",
    themeLightLabel: "Light",
    themeDarkLabel: "Dark",
    heroHeading: "Publish standalone HTML/CSS artifacts on an isolated origin",
    heroLead:
      "Pages Arcana lets AI agents and applications publish dashboards, analytical reports, infographics, and static website prototypes without running user JavaScript or exposing identity sessions.",
    heroCtaPrimary: "Start with API or MCP",
    heroCtaSecondary: "Explore zero-JS components",
    archLabel: "Origin-isolated publishing pipeline",
    archStep1Title: "App or AI Agent",
    archStep1Host: "Auth Arcana OIDC / MCP",
    archStep1Desc: "Sends HTML, CSS, and bounded raster images with scoped Bearer credentials.",
    archArrow1: "POST /api/v1/pages · pages.artifact.publish/1",
    archStep2Title: "Control API",
    archStep2Host: "arcanada.page",
    archStep2Desc: "Verifies JWKS scopes, enforces quotas, validates binary assets, and manages revocation epochs.",
    archArrow2: "Sanitized HTML + CSS · 8-char base62 code",
    archStep3Title: "Sandboxed Renderer",
    archStep3Host: "arcanada.page/bQ2Jm6Mt",
    archStep3Desc: "Shows the artifact in a frame of a small viewer shell. The framed document has an opaque-origin CSP sandbox (no allow-same-origin, zero user JS, hash-pinned platform theme toggle), zero cookies, and instant cache invalidation.",
    archetypesHeading: "Four artifact archetypes",
    archetypesDesc:
      "Designed for structured outputs generated by automated workflows, engineering tools, and AI agents.",
    archetypes: [
      {
        id: "dashboard",
        title: "Dashboards",
        description: "KPI grids, metric deltas, and pure-CSS bar charts for live operational snapshots.",
        tag: "archetype: dashboard"
      },
      {
        id: "report",
        title: "Analytical Reports",
        description: "Long-form briefings with structured callouts, tables, timelines, and validated figures.",
        tag: "archetype: report"
      },
      {
        id: "infographic",
        title: "Infographics",
        description: "Visual summaries combining custom CSS layouts, curated components, and raster illustrations.",
        tag: "archetype: infographic"
      },
      {
        id: "prototype",
        title: "Website Prototypes",
        description: "Shareable static HTML/CSS mockups and landing layouts with revocable review links.",
        tag: "archetype: prototype"
      }
    ],
    howToHeading: "How to use Pages Arcana",
    howToDesc:
      "Publish directly over the Control HTTP API with an Auth Arcana OIDC token, or connect AI agents through the Custodium MCP package.",
    tabListLabel: "Integration methods",
    tabHttpLabel: "HTTP API",
    tabMcpLabel: "Custodium MCP",
    httpIntro:
      "Authenticate requests with an Auth Arcana OIDC Bearer token (issuer https://auth.arcanada.ai, audience pages-arcana) carrying pages:read, pages:write, and pages:share scopes. New pages are always private by default.",
    httpCreateTitle: "1. Create a private-by-default page",
    httpShareTitle: "2. Enable an opaque unlisted link",
    httpRevokeTitle: "3. Revoke link and purge cache",
    mcpIntro:
      "AI agents inside Custodium publish artifacts via the pages.artifact.publish/1 library package or invoke the underlying MCP tools (pages.create, pages.update, pages.share, pages.revoke) with scoped authorization.",
    mcpPackageTitle: "Publish via Custodium package (pages.artifact.publish/1)",
    mcpToolsTitle: "Direct MCP tool lifecycle (create, update, share, revoke)",
    componentsHeading: "Curated zero-JS components",
    componentsDesc:
      "Eight first-party declarative HTML tags compiled by the sanitizer into accessible, responsive pure-CSS layouts.",
    components: [
      { tag: "<pa-kpi-grid>", attrs: "columns=2|3|4", description: "Responsive grid container for KPI metric cards." },
      { tag: "<pa-metric>", attrs: "label, value, delta, tone", description: "Single KPI card with optional delta and semantic tone." },
      { tag: "<pa-callout>", attrs: "tone, title", description: "Highlighted notice box for report summaries and warnings." },
      { tag: "<pa-bar-chart>", attrs: "title", description: "Pure-CSS horizontal bar chart container for <pa-bar> rows." },
      { tag: "<pa-bar>", attrs: "label, value, percent, display", description: "Horizontal progress bar item scaled from 0 to 100." },
      { tag: "<pa-timeline>", attrs: "title", description: "Vertical milestone sequence container for <pa-milestone> entries." },
      { tag: "<pa-milestone>", attrs: "date, title, status", description: "Dated milestone item with done, active, or planned state." },
      { tag: "<pa-badge>", attrs: "tone", description: "Compact inline status pill (neutral, info, success, warning, danger)." }
    ],
    previewLabel: "Rendered pure-CSS preview",
    previewPill: "0 B user JS · hash-pinned CSP",
    previewMetrics: [
      { label: "Active artifacts", value: "14 / 20", delta: "Pilot quota" },
      { label: "Sanitizer JS output", value: "0 bytes", delta: "Strict sandbox" },
      { label: "Revocation propagation", value: "Immediate", delta: "Epoch purge" }
    ],
    securityHeading: "Security isolation and pilot limits",
    securityDesc:
      "Every published artifact is treated as untrusted static content and rendered away from user sessions and admin planes.",
    securityItems: [
      {
        title: "Opaque-origin CSP sandbox",
        description: "Artifacts open on clean https://arcanada.page/bQ2Jm6Mt URLs. A viewer shell that keeps only the light or dark choice shows them in a frame with an opaque-origin CSP sandbox (without allow-same-origin), zero cookies and strict COOP/CORP headers."
      },
      {
        title: "Zero user JS (hash-pinned CSP)",
        description: "HTML and CSS are parsed and sanitized server-side; user scripts, event handlers, raw SVG, and external CSS url() calls are stripped."
      },
      {
        title: "Private by default & instant revocation",
        description: "Pages start private. Unlisted links use opaque tokens and epoch-bound asset URLs that invalidate synchronously on revoke."
      },
      {
        title: "Binary-validated raster assets",
        description: "PNG, JPEG, WebP, and GIF uploads are verified by binary magic signatures before attachment via asset://<id>."
      }
    ],
    limitsHeading: "Internal pilot quotas",
    limits: [
      { label: "HTML document size", value: "128 KiB" },
      { label: "CSS stylesheet size", value: "64 KiB" },
      { label: "Raster images per page", value: "8 images / 2 MiB" },
      { label: "Active pages per account", value: "20 active pages" },
      { label: "Default artifact retention", value: "7d TTL" }
    ],
    disclosureAriaLabel: "No-Privacy and Analytics Disclosure",
    disclosureHeading: "No Privacy or Confidentiality & Analytics Disclosure",
    disclosureBodyHtml:
      "Using Pages Arcana means accepting the <strong>complete absence of privacy and confidentiality</strong>. Visit and usage data are collected, and hosted content may be read or processed by the platform. This applies to <strong>all pages</strong> &mdash; including private/unlisted pages shared only by link and pages shared with specific Arcanada users (contacts/friends). Google Analytics (whose provider may process and share data with third parties) is used only on this website and only with your consent; views of published pages are counted by the platform itself and are not sent to Google. Pages Arcana is a demonstration and showcase platform, not confidential storage. If this does not suit you, do not use the service and delete your materials.",
    declineLabel: "Decline and leave",
    footerTagline: "Origin-isolated HTML/CSS artifact publishing for AI agents and applications.",
    footerSlogan: "One human life matters",
    footerLinksHeading: "Laboratory",
    footerEcosystemLabel: "Pages Arcana at Arcanada Laboratory",
    footerRepoLabel: "GitHub Repository",
    footerStatusHeading: "Status & Policy",
    footerPilotNote: "Public external uploads remain disabled until internal pilot verification is complete.",
    footerBetaNote: "Free beta is active for registered Arcanada accounts.",
    footerNotice:
      "No privacy or confidentiality: visit counting and content processing by the platform apply to all pages, including unlisted and contact-shared pages. Published pages send nothing to Google Analytics.",
    footerDeclineLabel: "Decline and leave",
    footerLabLine: "A project of the Laboratory of Autonomous Systems and Technologies (LAST)",
    footerOperator: "Operator: Pavel Valentov, an individual; the company is not yet incorporated (registration pending)",
    consentHeading: "Google Analytics",
    consentBody: "May we measure visits to this website with Google Analytics? Google receives nothing from this page unless you accept. Views of published pages are counted by our own server and are not sent to Google.",
    consentAccept: "Accept analytics",
    consentReject: "Reject analytics",
    consentSettings: "Analytics settings",
    consentError: "Your choice could not be saved. Block Google in your browser or clear the data stored for this site."
  },
  ru: {
    htmlLang: "ru",
    title: "Pages Arcana — Изолированная публикация HTML/CSS-артефактов",
    metaDescription:
      "Pages Arcana — сервис изолированной публикации и рендеринга HTML/CSS-артефактов для ИИ-агентов и приложений лаборатории Arcanada.",
    skipToContent: "Перейти к основному содержанию",
    brandName: "Pages Arcana",
    badgeBeta: "Бесплатная бета",
    badgePilot: "В разработке — Внутренний пилот",
    navAriaLabel: "Основная навигация",
    navOverview: "Обзор",
    navHowToUse: "Как использовать",
    navComponents: "Компоненты",
    navSecurity: "Безопасность",
    langNavLabel: "Выбор языка",
    themeToggleLabel: "Переключить тему оформления",
    themeLightLabel: "Светлая",
    themeDarkLabel: "Тёмная",
    heroHeading: "Публикуйте автономные HTML/CSS-артефакты на изолированном домене",
    heroLead:
      "Pages Arcana позволяет ИИ-агентам и приложениям публиковать дашборды, аналитические отчёты, инфографику и статические прототипы сайтов без пользовательского JavaScript и без доступа к сессиям авторизации.",
    heroCtaPrimary: "Начать с API или MCP",
    heroCtaSecondary: "Смотреть zero-JS компоненты",
    archLabel: "Конвейер изолированной публикации",
    archStep1Title: "Приложение или ИИ-агент",
    archStep1Host: "Auth Arcana OIDC / MCP",
    archStep1Desc: "Передаёт HTML, CSS и ограниченные растровые изображения с Bearer-токеном.",
    archArrow1: "POST /api/v1/pages · pages.artifact.publish/1",
    archStep2Title: "Control API",
    archStep2Host: "arcanada.page",
    archStep2Desc: "Проверяет JWKS и скоупы, контролирует квоты, валидирует изображения и эпохи отзыва.",
    archArrow2: "Очищенный HTML + CSS · 8-символьный base62-код",
    archStep3Title: "Песочница рендерера",
    archStep3Host: "arcanada.page/bQ2Jm6Mt",
    archStep3Desc: "Показывает страницу в рамке небольшой оболочки просмотра. Документ в рамке работает в непрозрачной песочнице CSP без allow-same-origin и пользовательского JS (только платформенный переключатель темы по SHA-256), без cookie и с мгновенной очисткой кэша.",
    archetypesHeading: "Четыре архетипа артефактов",
    archetypesDesc:
      "Создан для структурированных материалов, которые генерируют автоматические пайплайны, инженерные инструменты и ИИ-агенты.",
    archetypes: [
      {
        id: "dashboard",
        title: "Дашборды",
        description: "Сетки KPI, динамика метрик и горизонтальные диаграммы на чистом CSS для оперативных сводок.",
        tag: "archetype: dashboard"
      },
      {
        id: "report",
        title: "Аналитические отчёты",
        description: "Подробные обзоры со структурированными выносками, таблицами, таймлайнами и иллюстрациями.",
        tag: "archetype: report"
      },
      {
        id: "infographic",
        title: "Инфографика",
        description: "Визуальные сводки, объединяющие чистый CSS, курируемые компоненты и растровую графику.",
        tag: "archetype: infographic"
      },
      {
        id: "prototype",
        title: "Прототипы сайтов",
        description: "Статические HTML/CSS-макеты и лендинги с отзываемыми ссылками для согласования.",
        tag: "archetype: prototype"
      }
    ],
    howToHeading: "Как использовать Pages Arcana",
    howToDesc:
      "Публикуйте напрямую через HTTP API с OIDC-токеном Auth Arcana или подключайте ИИ-агентов через пакет Custodium MCP.",
    tabListLabel: "Способы интеграции",
    tabHttpLabel: "HTTP API",
    tabMcpLabel: "Custodium MCP",
    httpIntro:
      "Авторизуйте запросы Bearer-токеном Auth Arcana OIDC (issuer https://auth.arcanada.ai, audience pages-arcana) со скоупами pages:read, pages:write и pages:share. Новые страницы всегда создаются приватными по умолчанию.",
    httpCreateTitle: "1. Создать приватную страницу",
    httpShareTitle: "2. Включить непрозрачную ссылку без индексации",
    httpRevokeTitle: "3. Отозвать ссылку и очистить кэш",
    mcpIntro:
      "ИИ-агенты в Custodium публикуют артефакты через библиотечный пакет pages.artifact.publish/1 или вызывают MCP-инструменты (pages.create, pages.update, pages.share, pages.revoke) с ограниченными скоупами.",
    mcpPackageTitle: "Публикация через пакет Custodium (pages.artifact.publish/1)",
    mcpToolsTitle: "Жизненный цикл MCP-инструментов (create, update, share, revoke)",
    componentsHeading: "Курируемые zero-JS компоненты",
    componentsDesc:
      "Восемь декларативных HTML-тегов первой стороны, которые санитайзер преобразует в доступные адаптивные блоки на чистом CSS.",
    components: [
      { tag: "<pa-kpi-grid>", attrs: "columns=2|3|4", description: "Адаптивная сетка для карточек ключевых метрик." },
      { tag: "<pa-metric>", attrs: "label, value, delta, tone", description: "Карточка KPI с показателем, дельтой и семантическим тоном." },
      { tag: "<pa-callout>", attrs: "tone, title", description: "Акцентный блок для выводов, заметок и предупреждений." },
      { tag: "<pa-bar-chart>", attrs: "title", description: "Контейнер горизонтальной диаграммы на чистом CSS для <pa-bar>." },
      { tag: "<pa-bar>", attrs: "label, value, percent, display", description: "Строка диаграммы со шкалой заполнения от 0 до 100." },
      { tag: "<pa-timeline>", attrs: "title", description: "Вертикальная лента этапов для элементов <pa-milestone>." },
      { tag: "<pa-milestone>", attrs: "date, title, status", description: "Этап с датой и статусом done, active или planned." },
      { tag: "<pa-badge>", attrs: "tone", description: "Компактная строчная метка статуса (neutral, info, success, warning, danger)." }
    ],
    previewLabel: "Предпросмотр чистого CSS-рендера",
    previewPill: "0 Б пользовательского JS · CSP SHA-256",
    previewMetrics: [
      { label: "Активных страниц", value: "14 / 20", delta: "Квота пилота" },
      { label: "Пользовательский JS", value: "0 байт", delta: "Строгая песочница" },
      { label: "Отзыв ссылки", value: "Мгновенно", delta: "Сброс эпохи" }
    ],
    securityHeading: "Изоляция безопасности и лимиты пилота",
    securityDesc:
      "Каждый опубликованный артефакт обрабатывается как недоверенный статический контент и рендерится отдельно от пользовательских сессий.",
    securityItems: [
      {
        title: "CSP-песочница с непрозрачным origin",
        description: "Артефакты открываются по коротким ссылкам https://arcanada.page/bQ2Jm6Mt. Оболочка просмотра хранит только выбор светлой или тёмной темы и показывает их в рамке с CSP-песочницей без allow-same-origin, без cookie и со строгими заголовками COOP/CORP."
      },
      {
        title: "Без пользовательского JS (CSP по SHA-256)",
        description: "HTML и CSS очищаются на сервере: пользовательские скрипты, обработчики событий, сырой SVG и внешние CSS url() удаляются."
      },
      {
        title: "Приватность по умолчанию и мгновенный отзыв",
        description: "Страницы создаются приватными. Ссылки без индексации используют непрозрачные токены и привязанные к эпохе URL ассетов."
      },
      {
        title: "Проверка бинарных сигнатур изображений",
        description: "Загрузки PNG, JPEG, WebP и GIF проверяются по бинарным сигнатурам перед подключением через asset://<id>."
      }
    ],
    limitsHeading: "Лимиты внутреннего пилота",
    limits: [
      { label: "Размер HTML-документа", value: "128 KiB" },
      { label: "Размер CSS-стилей", value: "64 KiB" },
      { label: "Растровые изображения", value: "8 изображений / 2 MiB" },
      { label: "Активных страниц на аккаунт", value: "20 активных страниц" },
      { label: "Срок хранения по умолчанию", value: "7d TTL" }
    ],
    disclosureAriaLabel: "Уведомление об отсутствии приватности и сборе аналитики",
    disclosureHeading: "Отсутствие приватности и сбор аналитики",
    disclosureBodyHtml:
      "Использование Pages Arcana означает согласие с <strong>полным отсутствием приватности и конфиденциальности</strong>. Собираются данные о посещениях и использовании, а размещённый контент может читаться и обрабатываться платформой. Это относится ко <strong>всем страницам</strong> &mdash; включая приватные/неиндексируемые страницы, доступные только по ссылке, и страницы, которыми вы делитесь с конкретными пользователями Arcanada (контактами/друзьями). Google Analytics (поставщик которого может обрабатывать данные и передавать их третьим лицам) используется только на этом сайте и только с вашего согласия; просмотры опубликованных страниц считает сама платформа и не передаёт их Google. Pages Arcana &mdash; демонстрационная и витринная платформа, а не конфиденциальное хранилище. Если это вам не подходит, не используйте сервис и удалите свои материалы.",
    declineLabel: "Отказаться и уйти",
    footerTagline: "Изолированная публикация HTML/CSS-артефактов для ИИ-агентов и приложений.",
    footerSlogan: "Жизнь одного человека имеет значение",
    footerLinksHeading: "Лаборатория",
    footerEcosystemLabel: "Pages Arcana в лаборатории Arcanada",
    footerRepoLabel: "Репозиторий GitHub",
    footerStatusHeading: "Статус и политика",
    footerPilotNote: "Публичные внешние загрузки отключены до завершения проверки внутреннего пилота.",
    footerBetaNote: "Бесплатная бета доступна для зарегистрированных аккаунтов Arcanada.",
    footerNotice:
      "Без приватности и конфиденциальности: учёт посещений и обработка контента платформой применяются ко всем страницам, включая доступные только по ссылке и расшаренные контактам. Опубликованные страницы ничего не передают в Google Analytics.",
    footerDeclineLabel: "Отказаться и уйти",
    footerLabLine: "Проект Лаборатории Автономных Систем и Технологий (LAST)",
    footerOperator: "Оператор: Павел Валентов, физическое лицо; компания ещё не зарегистрирована (регистрация в процессе)",
    consentHeading: "Google Analytics",
    consentBody: "Разрешить измерять посещения этого сайта с помощью Google Analytics? Без вашего согласия эта страница ничего не передаёт Google. Просмотры опубликованных страниц считает наш собственный сервер и не передаёт их Google.",
    consentAccept: "Разрешить аналитику",
    consentReject: "Отклонить аналитику",
    consentSettings: "Настройки аналитики",
    consentError: "Не удалось сохранить выбор. Заблокируйте Google в браузере или очистите данные этого сайта."
  },
  "zh-Hans": {
    htmlLang: "zh-Hans",
    title: "Pages Arcana — 隔离源站 HTML/CSS 产物发布平台",
    metaDescription:
      "Pages Arcana — Arcanada 实验室推出的隔离源站 HTML/CSS 产物发布与渲染服务，面向 AI 智能体与开发者应用。",
    skipToContent: "跳至主要内容",
    brandName: "Pages Arcana",
    badgeBeta: "免费公测",
    badgePilot: "开发中 — 内部试点",
    navAriaLabel: "主导航",
    navOverview: "概览",
    navHowToUse: "使用指南",
    navComponents: "组件",
    navSecurity: "安全与限额",
    langNavLabel: "语言切换",
    themeToggleLabel: "切换主题模式",
    themeLightLabel: "浅色",
    themeDarkLabel: "深色",
    heroHeading: "在独立隔离源站发布静态 HTML/CSS 产物",
    heroLead:
      "Pages Arcana 帮助 AI 智能体和应用程序快速发布仪表盘、分析报告、信息图和静态网站原型，全程零用户 JavaScript 执行，与身份认证和管理会话严格隔离。",
    heroCtaPrimary: "通过 API 或 MCP 开始",
    heroCtaSecondary: "查看零 JS 组件",
    archLabel: "源站隔离发布链路",
    archStep1Title: "应用或 AI 智能体",
    archStep1Host: "Auth Arcana OIDC / MCP",
    archStep1Desc: "携带受限权限的 Bearer 令牌，提交 HTML、CSS 与受限光栅图片。",
    archArrow1: "POST /api/v1/pages · pages.artifact.publish/1",
    archStep2Title: "控制平面 API",
    archStep2Host: "arcanada.page",
    archStep2Desc: "验证 JWKS 权限范围、执行配额与二进制图片校验，并管理链接撤销纪元。",
    archArrow2: "净化后的 HTML + CSS · 8 位 base62 短码",
    archStep3Title: "沙箱渲染器",
    archStep3Host: "arcanada.page/bQ2Jm6Mt",
    archStep3Desc: "在小型查看外壳的框架中显示页面。框架内的文档使用不透明源站 CSP 沙箱（无 allow-same-origin、零用户 JS、仅允许 SHA-256 哈希固定的平台主题脚本），无 Cookie 传递，撤销时即时清除缓存。",
    archetypesHeading: "四种核心产物形态",
    archetypesDesc: "专为自动化流程、工程工具与 AI 智能体生成的结构化可视化输出而设计。",
    archetypes: [
      {
        id: "dashboard",
        title: "仪表盘",
        description: "通过 KPI 指标网格、趋势增幅和纯 CSS 条形图呈现实时运营快照。",
        tag: "archetype: dashboard"
      },
      {
        id: "report",
        title: "分析报告",
        description: "支持提示框、数据表格、时间轴与经过校验的图片配图，适合结构化简报。",
        tag: "archetype: report"
      },
      {
        id: "infographic",
        title: "信息图",
        description: "结合自定义 CSS 排版、精选声明式组件与光栅插图，构建清晰视觉摘要。",
        tag: "archetype: infographic"
      },
      {
        id: "prototype",
        title: "网站原型",
        description: "快速分享静态 HTML/CSS 页面与着陆页原型，并可随时撤销评审链接。",
        tag: "archetype: prototype"
      }
    ],
    howToHeading: "如何使用 Pages Arcana",
    howToDesc:
      "既可使用 Auth Arcana OIDC 令牌直接调用控制平面 HTTP API，也可通过 Custodium MCP 软件包让 AI 智能体自动发布。",
    tabListLabel: "集成方式",
    tabHttpLabel: "HTTP API",
    tabMcpLabel: "Custodium MCP",
    httpIntro:
      "使用 Auth Arcana OIDC Bearer 令牌（签发方 https://auth.arcanada.ai，受众 pages-arcana）并申请 pages:read、pages:write 与 pages:share 权限。所有新页面默认保持私有。",
    httpCreateTitle: "1. 创建默认私有页面",
    httpShareTitle: "2. 生成不可预测的不公开链接",
    httpRevokeTitle: "3. 立即撤销链接并清除缓存",
    mcpIntro:
      "Custodium 中的 AI 智能体可通过 pages.artifact.publish/1 扩展包发布产物，或按需调用 MCP 工具（pages.create、pages.update、pages.share、pages.revoke）。",
    mcpPackageTitle: "通过 Custodium 扩展包发布（pages.artifact.publish/1）",
    mcpToolsTitle: "直接调用 MCP 工具（create、update、share、revoke）",
    componentsHeading: "精选零 JS 声明式组件",
    componentsDesc: "内置 8 个第一方声明式 HTML 标签，由服务端净化器编译为响应式纯 CSS 布局。",
    components: [
      { tag: "<pa-kpi-grid>", attrs: "columns=2|3|4", description: "用于排列 KPI 指标卡片的响应式网格容器。" },
      { tag: "<pa-metric>", attrs: "label, value, delta, tone", description: "单个关键指标卡片，支持变化量与语义色调。" },
      { tag: "<pa-callout>", attrs: "tone, title", description: "用于报告重点提示、摘要与风险说明的高亮框。" },
      { tag: "<pa-bar-chart>", attrs: "title", description: "纯 CSS 水平条形图容器，内部包含 <pa-bar> 项。" },
      { tag: "<pa-bar>", attrs: "label, value, percent, display", description: "单行水平进度条，支持 0 至 100 百分比刻度。" },
      { tag: "<pa-timeline>", attrs: "title", description: "纵向里程碑时间轴容器，包含 <pa-milestone> 节点。" },
      { tag: "<pa-milestone>", attrs: "date, title, status", description: "带日期与状态（done、active、planned）的节点项。" },
      { tag: "<pa-badge>", attrs: "tone", description: "紧凑行内状态徽章（neutral、info、success、warning、danger）。" }
    ],
    previewLabel: "纯 CSS 渲染预览",
    previewPill: "0 B 用户 JS · SHA-256 固定 CSP",
    previewMetrics: [
      { label: "活跃页面配额", value: "14 / 20", delta: "试点上限" },
      { label: "用户脚本输出", value: "0 字节", delta: "严格沙箱" },
      { label: "链接撤销生效", value: "即时生效", delta: "纪元清缓存" }
    ],
    securityHeading: "安全隔离与试点限额",
    securityDesc: "所有发布产物均被视为非受信任静态内容，在与身份认证和管理会话完全隔离的源站上渲染。",
    securityItems: [
      {
        title: "不透明源站 CSP 沙箱",
        description: "所有产物通过简洁地址 https://arcanada.page/bQ2Jm6Mt 打开。查看外壳只保存浅色或深色选择，并在带有不透明源站 CSP 沙箱（不含 allow-same-origin）的框架中显示产物，不携带 Cookie，并启用严格 COOP/CORP 安全响应头。"
      },
      {
        title: "零用户 JS 沙箱（SHA-256 固定 CSP）",
        description: "服务端解析并净化 HTML 与 CSS，自动移除用户脚本、事件属性、原始 SVG 及外部 CSS url() 调用。"
      },
      {
        title: "默认私有与即时撤销",
        description: "新页面默认私有；不公开链接采用不可预测令牌与绑定纪元的资源地址，撤销后同步失效。"
      },
      {
        title: "二进制签名图片校验",
        description: "PNG、JPEG、WebP 与 GIF 上传均经二进制魔数校验，再通过 asset://<id> 安全引用。"
      }
    ],
    limitsHeading: "内部试点配额",
    limits: [
      { label: "HTML 文档上限", value: "128 KiB" },
      { label: "CSS 样式表上限", value: "64 KiB" },
      { label: "单页光栅图片", value: "8 张 / 2 MiB" },
      { label: "单账号活跃页面", value: "20 个活跃页面" },
      { label: "默认保留时长", value: "7d TTL" }
    ],
    disclosureAriaLabel: "无隐私保障与分析数据披露声明",
    disclosureHeading: "无隐私或保密性保障及分析披露",
    disclosureBodyHtml:
      "使用 Pages Arcana 即表示您接受<strong>完全不提供隐私与保密性保障</strong>。平台会收集访问和使用数据，且托管内容可能被平台读取或处理。此声明适用于<strong>所有页面</strong>&mdash;&mdash;包括仅通过不公开链接分享的页面，以及分享给特定 Arcanada 用户（联系人/好友）的页面。Google Analytics（其提供方可能会处理数据并与第三方共享）仅用于本网站，且仅在您同意后启用；已发布页面的浏览量由平台自行统计，不会发送给 Google。Pages Arcana 是演示与展示平台，而非机密存储空间。如果这不符合您的需求，请勿使用本服务并删除您的材料。",
    declineLabel: "拒绝并离开",
    footerTagline: "面向 AI 智能体与开发者的隔离源站 HTML/CSS 产物发布平台。",
    footerSlogan: "每一个人的生命都至关重要",
    footerLinksHeading: "实验室链接",
    footerEcosystemLabel: "Arcanada 实验室介绍页",
    footerRepoLabel: "GitHub 代码仓库",
    footerStatusHeading: "当前状态与政策",
    footerPilotNote: "在完成内部试点验证前，面向公众的外部上传保持关闭状态。",
    footerBetaNote: "已注册的 Arcanada 账号可使用免费公测版。",
    footerNotice:
      "无隐私或保密性保障：访问统计与平台内容处理适用于所有页面，含不公开链接分享页与联系人分享页。已发布页面不会向 Google Analytics 发送任何数据。",
    footerDeclineLabel: "拒绝并离开",
    footerLabLine: "自主系统与技术实验室（LAST）的项目",
    footerOperator: "运营者：Pavel Valentov（个人）；公司尚未注册（注册办理中）",
    consentHeading: "Google Analytics",
    consentBody: "是否允许我们使用 Google Analytics 统计本网站的访问情况？在您同意之前，本页面不会向 Google 发送任何数据。已发布页面的浏览量由我们自己的服务器统计，不会发送给 Google。",
    consentAccept: "接受分析",
    consentReject: "拒绝分析",
    consentSettings: "分析设置",
    consentError: "无法保存您的选择。请在浏览器中屏蔽 Google，或清除本网站存储的数据。"
  }
};

const HTTP_CREATE_SNIPPET = `curl -X POST https://arcanada.page/api/v1/pages \\
  -H "Authorization: Bearer $OIDC_ACCESS_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "title": "Q4 Latency Snapshot",
    "archetype": "dashboard",
    "html": "<pa-kpi-grid columns=\\"2\\"><pa-metric label=\\"P95\\" value=\\"42ms\\" delta=\\"-12%\\" tone=\\"positive\\"></pa-metric></pa-kpi-grid>",
    "css": "body { font-family: system-ui; }"
  }'`;

const HTTP_SHARE_SNIPPET = `curl -X POST https://arcanada.page/api/v1/pages/$PAGE_ID/share \\
  -H "Authorization: Bearer $OIDC_ACCESS_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"visibility": "unlisted"}'

# -> { "shortCode": "bQ2Jm6Mt", "shareUrl": "https://arcanada.page/bQ2Jm6Mt", "links": { "unlisted": "https://arcanada.page/bQ2Jm6Mt" } }`;

const HTTP_REVOKE_SNIPPET = `curl -X POST https://arcanada.page/api/v1/pages/$PAGE_ID/revoke \\
  -H "Authorization: Bearer $OIDC_ACCESS_TOKEN"

# -> { "revoked": true, "visibility": "private", "cachePurged": true }`;

const MCP_PACKAGE_SNIPPET = `{
  "package": "pages.artifact.publish/1",
  "input": {
    "title": "Weekly Reliability Report",
    "archetype": "report",
    "html": "<pa-callout tone=\\"info\\" title=\\"Summary\\">All SLOs met.</pa-callout>",
    "css": "",
    "shareUnlisted": true
  }
}`;

const MCP_TOOLS_SNIPPET = `// 1. pages.create   (scope: pages:write)  -> private draft + pageId
// 2. pages.update   (scope: pages:write)  -> revise HTML, CSS, or TTL
// 3. pages.share    (scope: pages:share)  -> { pageId, visibility: "unlisted" }
// 4. pages.revoke   (scope: pages:share)  -> { pageId } -> instant epoch purge`;

function archetypeIconSvg(id: string): string {
  switch (id) {
    case "dashboard":
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>`;
    case "report":
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`;
    case "infographic":
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`;
    default:
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><line x1="2" y1="9" x2="22" y2="9"/><circle cx="6" cy="6.5" r="0.8"/><circle cx="9" cy="6.5" r="0.8"/></svg>`;
  }
}

export function buildLandingHtml(config: AppConfig, lang: SupportedLang): string {
  const copy = LANDING_COPY[lang];
  const apiOrigin = config.apiOrigin.replace(/\/+$/, "");
  const badgeText = config.publicBetaUploadsEnabled ? copy.badgeBeta : copy.badgePilot;
  const statusNote = config.publicBetaUploadsEnabled ? copy.footerBetaNote : copy.footerPilotNote;

  // No Google tag in the HTML: /ga-init.js loads it only after the visitor accepts.
  const ga4Tag = config.ga4MeasurementId ? `  <script defer src="/ga-init.js"></script>\n` : "";
  const consentSettings = config.ga4MeasurementId
    ? `\n        <button type="button" class="consent-settings" id="analytics-consent-settings" hidden>${escapeHtml(copy.consentSettings)}</button>`
    : "";
  const consentPanel = config.ga4MeasurementId
    ? `\n\n  <section class="consent-panel" id="analytics-consent-panel" aria-labelledby="analytics-consent-heading" tabindex="-1" hidden>
    <div class="container consent-inner">
      <div class="consent-text">
        <h2 id="analytics-consent-heading">${escapeHtml(copy.consentHeading)}</h2>
        <p>${escapeHtml(copy.consentBody)}</p>
        <p class="consent-error" id="analytics-consent-error" role="alert" hidden>${escapeHtml(copy.consentError)}</p>
      </div>
      <div class="consent-actions">
        <button type="button" class="consent-btn" id="analytics-consent-accept">${escapeHtml(copy.consentAccept)}</button>
        <button type="button" class="consent-btn" id="analytics-consent-reject">${escapeHtml(copy.consentReject)}</button>
      </div>
    </div>
  </section>`
    : "";
  const gscMeta = config.gscVerificationToken
    ? `  <meta name="google-site-verification" content="${escapeHtml(config.gscVerificationToken)}">\n`
    : "";

  const canonicalUrl = `${apiOrigin}/${lang}/`;
  const enUrl = `${apiOrigin}/en/`;
  const ruUrl = `${apiOrigin}/ru/`;
  const zhUrl = `${apiOrigin}/zh-Hans/`;

  const arcanadaHomeUrl = `https://arcanada.ai/${lang}/`;
  const labId = "https://arcanada.ai/#organization";
  const structuredData = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": labId, name: "Arcanada", url: "https://arcanada.ai/", sameAs: ["https://github.com/Arcanada-one", "https://www.linkedin.com/company/arcanada/"] },
      { "@type": "WebSite", "@id": `${apiOrigin}/#website`, name: copy.brandName, url: `${apiOrigin}/`, publisher: { "@id": labId } },
      { "@type": "SoftwareApplication", "@id": `${apiOrigin}/#app`, name: copy.brandName, url: canonicalUrl, description: copy.metaDescription, applicationCategory: "DeveloperApplication", inLanguage: copy.htmlLang, publisher: { "@id": labId } },
    ],
  }).replaceAll("<", "\\u003c");
  const arcanadaEcosystemUrl = `https://arcanada.ai/${lang}/ecosystem/pages-arcana`;

  const archetypesHtml = copy.archetypes
    .map(
      (item) => `        <article class="card archetype-card">
          <div class="card-icon">${archetypeIconSvg(item.id)}</div>
          <h3>${escapeHtml(item.title)}</h3>
          <p>${escapeHtml(item.description)}</p>
          <span class="code-chip">${escapeHtml(item.tag)}</span>
        </article>`
    )
    .join("\n");

  const componentsHtml = copy.components
    .map(
      (comp) => `        <article class="component-card">
          <code class="component-tag">${escapeHtml(comp.tag)}</code>
          <p>${escapeHtml(comp.description)}</p>
          <span class="component-attrs">${escapeHtml(comp.attrs)}</span>
        </article>`
    )
    .join("\n");

  const previewMetricsHtml = copy.previewMetrics
    .map(
      (m) => `          <div class="demo-metric">
            <span class="demo-metric-label">${escapeHtml(m.label)}</span>
            <span class="demo-metric-value">${escapeHtml(m.value)}</span>
            <span class="demo-metric-delta">${escapeHtml(m.delta)}</span>
          </div>`
    )
    .join("\n");

  const securityItemsHtml = copy.securityItems
    .map(
      (item) => `          <article class="security-item">
            <h3>${escapeHtml(item.title)}</h3>
            <p>${escapeHtml(item.description)}</p>
          </article>`
    )
    .join("\n");

  const limitsHtml = copy.limits
    .map(
      (lim) => `            <li>
              <span>${escapeHtml(lim.label)}</span>
              <span class="limit-value">${escapeHtml(lim.value)}</span>
            </li>`
    )
    .join("\n");

  return `<!doctype html>
<html lang="${copy.htmlLang}" data-page-lang="${copy.htmlLang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${escapeHtml(copy.metaDescription)}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(copy.title)}">
  <meta property="og:description" content="${escapeHtml(copy.metaDescription)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(apiOrigin)}/og-default.png">
  <link rel="alternate" hreflang="en" href="${escapeHtml(enUrl)}">
  <link rel="alternate" hreflang="ru" href="${escapeHtml(ruUrl)}">
  <link rel="alternate" hreflang="zh-Hans" href="${escapeHtml(zhUrl)}">
  <link rel="alternate" hreflang="x-default" href="${escapeHtml(enUrl)}">
${gscMeta}  <script src="/site-ui.js"></script>
  <link rel="stylesheet" href="/landing.css">
${ga4Tag}  <title>${escapeHtml(copy.title)}</title>
  <script type="application/ld+json">${structuredData}</script>
</head>
<body><!--email_off-->
  <a class="skip-link" href="#main-content">${escapeHtml(copy.skipToContent)}</a>

  <header class="site-header">
    <div class="container header-inner">
      <a class="brand-link" href="/${lang}/">
        <span class="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
        </span>
        <span>${escapeHtml(copy.brandName)}</span>
      </a>

      <nav class="primary-nav" aria-label="${escapeHtml(copy.navAriaLabel)}">
        <a href="#overview">${escapeHtml(copy.navOverview)}</a>
        <a href="#how-to-use">${escapeHtml(copy.navHowToUse)}</a>
        <a href="#components">${escapeHtml(copy.navComponents)}</a>
        <a href="#security">${escapeHtml(copy.navSecurity)}</a>
      </nav>

      <div class="header-controls">
        <nav class="lang-switch" aria-label="${escapeHtml(copy.langNavLabel)}">
          <a href="/en/" data-lang-switch="en"${lang === "en" ? ' aria-current="page"' : ""}>EN</a>
          <a href="/ru/" data-lang-switch="ru"${lang === "ru" ? ' aria-current="page"' : ""}>RU</a>
          <a href="/zh-Hans/" data-lang-switch="zh-Hans"${lang === "zh-Hans" ? ' aria-current="page"' : ""}>中文</a>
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
    </div>
  </header>

  <main id="main-content">
    <section id="overview" class="hero">
      <div class="container hero-grid">
        <div>
          <span class="eyebrow"><span class="status-dot" aria-hidden="true"></span>${escapeHtml(badgeText)}</span>
          <h1>${escapeHtml(copy.heroHeading)}</h1>
          <p class="lead">${escapeHtml(copy.heroLead)}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="#how-to-use">${escapeHtml(copy.heroCtaPrimary)}</a>
            <a class="btn btn-secondary" href="#components">${escapeHtml(copy.heroCtaSecondary)}</a>
          </div>
        </div>

        <aside class="arch-card" aria-label="${escapeHtml(copy.archLabel)}">
          <p class="arch-card-label">${escapeHtml(copy.archLabel)}</p>
          <div class="arch-flow">
            <div class="arch-node">
              <div class="arch-node-top">
                <span class="arch-node-title">${escapeHtml(copy.archStep1Title)}</span>
                <span class="arch-node-host">${escapeHtml(copy.archStep1Host)}</span>
              </div>
              <p class="arch-node-desc">${escapeHtml(copy.archStep1Desc)}</p>
            </div>
            <div class="arch-arrow" aria-hidden="true">&darr; ${escapeHtml(copy.archArrow1)}</div>
            <div class="arch-node">
              <div class="arch-node-top">
                <span class="arch-node-title">${escapeHtml(copy.archStep2Title)}</span>
                <span class="arch-node-host">${escapeHtml(copy.archStep2Host)}</span>
              </div>
              <p class="arch-node-desc">${escapeHtml(copy.archStep2Desc)}</p>
            </div>
            <div class="arch-arrow" aria-hidden="true">&darr; ${escapeHtml(copy.archArrow2)}</div>
            <div class="arch-node arch-node-isolated">
              <div class="arch-node-top">
                <span class="arch-node-title">${escapeHtml(copy.archStep3Title)}</span>
                <span class="arch-node-host">${escapeHtml(copy.archStep3Host)}</span>
              </div>
              <p class="arch-node-desc">${escapeHtml(copy.archStep3Desc)}</p>
            </div>
          </div>
        </aside>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-header">
          <h2>${escapeHtml(copy.archetypesHeading)}</h2>
          <p class="section-desc">${escapeHtml(copy.archetypesDesc)}</p>
        </div>
        <div class="archetypes-grid">
${archetypesHtml}
        </div>
      </div>
    </section>

    <section id="how-to-use" class="section section-alt">
      <div class="container">
        <div class="section-header">
          <h2>${escapeHtml(copy.howToHeading)}</h2>
          <p class="section-desc">${escapeHtml(copy.howToDesc)}</p>
        </div>

        <div class="tabs-bar" role="tablist" aria-label="${escapeHtml(copy.tabListLabel)}" data-tab-list>
          <button type="button" class="tab-btn" role="tab" id="tab-http" aria-controls="panel-http" aria-selected="true" data-tab="http">${escapeHtml(copy.tabHttpLabel)}</button>
          <button type="button" class="tab-btn" role="tab" id="tab-mcp" aria-controls="panel-mcp" aria-selected="false" tabindex="-1" data-tab="mcp">${escapeHtml(copy.tabMcpLabel)}</button>
        </div>

        <div id="panel-http" class="tab-panel" role="tabpanel" aria-labelledby="tab-http" data-tab-panel="http">
          <p class="guide-intro">${escapeHtml(copy.httpIntro)}</p>
          <div class="code-grid">
            <div class="code-card code-card-full">
              <div class="code-card-head">
                <span class="code-card-title">${escapeHtml(copy.httpCreateTitle)}</span>
                <span class="code-card-tag">POST /api/v1/pages</span>
              </div>
              <pre class="code-block"><code>${escapeHtml(HTTP_CREATE_SNIPPET)}</code></pre>
            </div>
            <div class="code-card">
              <div class="code-card-head">
                <span class="code-card-title">${escapeHtml(copy.httpShareTitle)}</span>
                <span class="code-card-tag">POST /api/v1/pages/:id/share</span>
              </div>
              <pre class="code-block"><code>${escapeHtml(HTTP_SHARE_SNIPPET)}</code></pre>
            </div>
            <div class="code-card">
              <div class="code-card-head">
                <span class="code-card-title">${escapeHtml(copy.httpRevokeTitle)}</span>
                <span class="code-card-tag">POST /api/v1/pages/:id/revoke</span>
              </div>
              <pre class="code-block"><code>${escapeHtml(HTTP_REVOKE_SNIPPET)}</code></pre>
            </div>
          </div>
        </div>

        <div id="panel-mcp" class="tab-panel" role="tabpanel" aria-labelledby="tab-mcp" data-tab-panel="mcp" hidden>
          <p class="guide-intro">${escapeHtml(copy.mcpIntro)}</p>
          <div class="code-grid">
            <div class="code-card">
              <div class="code-card-head">
                <span class="code-card-title">${escapeHtml(copy.mcpPackageTitle)}</span>
                <span class="code-card-tag">pages.artifact.publish/1</span>
              </div>
              <pre class="code-block"><code>${escapeHtml(MCP_PACKAGE_SNIPPET)}</code></pre>
            </div>
            <div class="code-card">
              <div class="code-card-head">
                <span class="code-card-title">${escapeHtml(copy.mcpToolsTitle)}</span>
                <span class="code-card-tag">MCP Tools</span>
              </div>
              <pre class="code-block"><code>${escapeHtml(MCP_TOOLS_SNIPPET)}</code></pre>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section id="components" class="section">
      <div class="container">
        <div class="section-header">
          <h2>${escapeHtml(copy.componentsHeading)}</h2>
          <p class="section-desc">${escapeHtml(copy.componentsDesc)}</p>
        </div>
        <div class="components-grid">
${componentsHtml}
        </div>
        <div class="preview-strip">
          <div class="preview-strip-head">
            <span class="preview-label">${escapeHtml(copy.previewLabel)}</span>
            <span class="preview-pill">${escapeHtml(copy.previewPill)}</span>
          </div>
          <div class="preview-grid">
${previewMetricsHtml}
          </div>
        </div>
      </div>
    </section>

    <section id="security" class="section section-alt">
      <div class="container">
        <div class="section-header">
          <h2>${escapeHtml(copy.securityHeading)}</h2>
          <p class="section-desc">${escapeHtml(copy.securityDesc)}</p>
        </div>
        <div class="security-grid">
          <div class="security-list">
${securityItemsHtml}
          </div>
          <aside class="limits-card">
            <h3>${escapeHtml(copy.limitsHeading)}</h3>
            <ul class="limits-list">
${limitsHtml}
            </ul>
          </aside>
        </div>
      </div>
    </section>

    <section class="disclosure-section" aria-label="${escapeHtml(copy.disclosureAriaLabel)}">
      <div class="container">
        <div class="disclosure">
          <h2>${escapeHtml(copy.disclosureHeading)}</h2>
          <p>${copy.disclosureBodyHtml}</p>
          <div class="disclosure-actions">
            <a class="btn-decline" href="/decline">${escapeHtml(copy.declineLabel)}</a>
          </div>
        </div>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-grid">
      <div class="footer-col">
        <div class="footer-brand">
          <span class="brand-mark" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
          </span>
          <span>${escapeHtml(copy.brandName)}</span>
        </div>
        <p class="footer-tagline">${escapeHtml(copy.footerTagline)}</p>
        <p class="footer-slogan">${escapeHtml(copy.footerSlogan)}</p>
      </div>

      <div class="footer-col">
        <h3>${escapeHtml(copy.footerLinksHeading)}</h3>
        <ul class="footer-links">
          <li><a href="${escapeHtml(arcanadaHomeUrl)}">${escapeHtml(copy.footerLabLine)}</a></li>
          <li><a href="mailto:mail@arcanada.ai">mail@arcanada.ai</a></li>
          <li><a href="${escapeHtml(arcanadaEcosystemUrl)}">${escapeHtml(copy.footerEcosystemLabel)}</a></li>
          <li><a href="https://github.com/Arcanada-one/pages-arcana">${escapeHtml(copy.footerRepoLabel)}</a></li>
        </ul>
      </div>

      <div class="footer-col">
        <h3>${escapeHtml(copy.footerStatusHeading)}</h3>
        <span class="footer-status-badge"><span class="status-dot" aria-hidden="true"></span>${escapeHtml(badgeText)}</span>
        <p class="footer-note">${escapeHtml(statusNote)}</p>
        <p class="footer-note">${escapeHtml(copy.footerNotice)}</p>
        <p class="footer-note">${escapeHtml(copy.footerOperator)}</p>
        <a class="footer-decline-link" href="/decline">${escapeHtml(copy.footerDeclineLabel)}</a>${consentSettings}
      </div>
    </div>
  </footer>${consentPanel}
<!--/email_off--></body>
</html>`;
}

/**
 * First-party synchronous anti-FOUC & UI control script served at /site-ui.js.
 * - Whitelists localStorage values (theme: light|dark, lang: en|ru|zh-Hans)
 * - Powers accessible How-to-Use tabs (HTTP API / Custodium MCP)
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

  function bindTabs() {
    var tabLists = document.querySelectorAll("[data-tab-list]");
    for (var l = 0; l < tabLists.length; l++) {
      var list = tabLists[l];
      var tabs = list.querySelectorAll("[data-tab]");
      var activate = function (targetId, moveFocus) {
        for (var i = 0; i < tabs.length; i++) {
          var tab = tabs[i];
          var id = tab.getAttribute("data-tab");
          var active = id === targetId;
          tab.setAttribute("aria-selected", active ? "true" : "false");
          tab.setAttribute("tabindex", active ? "0" : "-1");
          var panel = document.querySelector('[data-tab-panel="' + id + '"]');
          if (panel) {
            if (active) panel.removeAttribute("hidden");
            else panel.setAttribute("hidden", "");
          }
          if (active && moveFocus) tab.focus();
        }
      };

      for (var t = 0; t < tabs.length; t++) {
        (function (idx) {
          tabs[idx].addEventListener("click", function () {
            var id = tabs[idx].getAttribute("data-tab");
            if (id) activate(id, false);
          });
          tabs[idx].addEventListener("keydown", function (ev) {
            var nextIdx = idx;
            if (ev.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
            else if (ev.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
            else if (ev.key === "Home") nextIdx = 0;
            else if (ev.key === "End") nextIdx = tabs.length - 1;
            else return;
            ev.preventDefault();
            var id = tabs[nextIdx].getAttribute("data-tab");
            if (id) activate(id, true);
          });
        })(t);
      }
    }
  }

  // Apply theme immediately in <head> before paint to prevent FOUC
  var initialTheme = resolveTheme();
  root.setAttribute("data-theme", initialTheme);
  root.style.colorScheme = initialTheme;

  function buildLangSwitchUrl(targetLang, currentLoc) {
    if (targetLang !== "en" && targetLang !== "ru" && targetLang !== "zh-Hans") {
      return null;
    }
    var pathname = currentLoc && typeof currentLoc.pathname === "string" ? currentLoc.pathname : "/";
    var search = currentLoc && typeof currentLoc.search === "string" ? currentLoc.search : "";
    var hash = currentLoc && typeof currentLoc.hash === "string" ? currentLoc.hash : "";
    var match = pathname.match(/^\\/(?:en|ru|zh-Hans)(\\/.*)?$/);
    var suffix = match && match[1] ? match[1] : "/";
    if (suffix.charAt(0) !== "/") suffix = "/" + suffix;
    if (suffix.indexOf("//") === 0 || suffix.indexOf("/\\\\") === 0 || /[\\x00-\\x1f\\x7f]/.test(suffix)) {
      suffix = "/";
    }
    if (search.length > 2049 || /[\\x00-\\x1f\\x7f]/.test(search)) search = "";
    if (/[\\x00-\\x1f\\x7f]/.test(hash)) hash = "";
    return "/" + targetLang + suffix + search + hash;
  }

  // Language links always point at the current route, query and fragment, so that
  // new-tab, middle-click and context-menu navigation keep them too.
  function syncLangLinks() {
    var links = document.querySelectorAll("[data-lang-switch]");
    for (var i = 0; i < links.length; i++) {
      var next = buildLangSwitchUrl(links[i].getAttribute("data-lang-switch"), window.location);
      if (next) links[i].setAttribute("href", next);
    }
  }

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
        if (target === "en" || target === "ru" || target === "zh-Hans") {
          safeSet(LANG_KEY, target);
          syncLangLinks();
        }
      });
      langLinks[i].addEventListener("auxclick", syncLangLinks);
    }

    syncLangLinks();
    if (typeof window.addEventListener === "function") {
      window.addEventListener("hashchange", syncLangLinks);
    }

    bindTabs();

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
