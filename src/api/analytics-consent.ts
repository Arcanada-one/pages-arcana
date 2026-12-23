/**
 * First-party analytics consent script, served at /ga-init.js.
 *
 * Nothing is requested from Google until the visitor accepts. After acceptance the
 * address sent to Google keeps only utm_* query parameters and no fragment, and a
 * referrer on this site is named only if it is a landing page: any other path can be
 * the secret link of a published page. The choice is kept in localStorage and can be
 * changed from the footer. If a rejection cannot be stored, the script fails closed.
 */
export function buildAnalyticsConsentScript(measurementId: string): string {
  return `(function () {
  "use strict";
  var ID = ${JSON.stringify(measurementId)};
  var KEY = "pages_arcana_analytics_consent";
  var SESSION_KEY = "pages_arcana_analytics_rejected";
  var disableKey = "ga-disable-" + ID;
  window[disableKey] = true;

  var stored = null;
  try {
    stored = localStorage.getItem(KEY);
    if (stored === "accepted") {
      // A stale grant in read-only storage must never start analytics.
      localStorage.setItem(KEY, "accepted");
    }
  } catch (_e) {
    stored = null;
  }
  if (stored !== "accepted" && stored !== "rejected") stored = null;
  try {
    if (sessionStorage.getItem(SESSION_KEY) === "1") stored = "rejected";
  } catch (_e) {
    // The persistent choice stays authoritative.
  }

  var started = false;
  var reopened = false;

  function isLandingPath(path) {
    return /^\\/(?:(?:en|ru|zh-Hans)\\/?)?$/.test(path);
  }

  function cleanUrl(raw, isReferrer) {
    try {
      var url = new URL(raw);
      if (url.protocol !== "https:" && url.protocol !== "http:") return "";
      if (isReferrer && (url.origin !== window.location.origin || !isLandingPath(url.pathname))) return url.origin + "/";
      var kept = new URLSearchParams();
      url.searchParams.forEach(function (value, name) {
        if (name.indexOf("utm_") === 0) kept.append(name, value);
      });
      var query = kept.toString();
      return url.origin + url.pathname + (query ? "?" + query : "");
    } catch (_e) {
      return "";
    }
  }

  function start() {
    started = true;
    window[disableKey] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("consent", "default", {
      analytics_storage: "denied", ad_storage: "denied",
      ad_user_data: "denied", ad_personalization: "denied"
    });
    window.gtag("consent", "update", { analytics_storage: "granted" });
    window.gtag("js", new Date());
    var params = {
      page_location: cleanUrl(window.location.href, false),
      page_referrer: document.referrer ? cleanUrl(document.referrer, true) : "",
      allow_google_signals: false,
      allow_ad_personalization_signals: false
    };
    window.gtag("set", { page_location: params.page_location, page_referrer: params.page_referrer });
    window.gtag("config", ID, params);
    var tag = document.createElement("script");
    tag.async = true;
    tag.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(ID);
    document.head.appendChild(tag);
  }

  function clearGoogleCookies() {
    var host = window.location.hostname;
    var domains = ["", host, "." + host];
    String(document.cookie || "").split(";").forEach(function (pair) {
      var name = pair.split("=")[0].trim();
      if (name !== "_ga" && name.indexOf("_ga_") !== 0) return;
      domains.forEach(function (domain) {
        document.cookie = name + "=; Max-Age=0; Path=/" + (domain ? "; Domain=" + domain : "");
      });
    });
  }

  function stop() {
    window[disableKey] = true;
    if (started) window.gtag("consent", "update", { analytics_storage: "denied" });
    clearGoogleCookies();
  }

  function byId(name) {
    return document.getElementById("analytics-consent-" + name);
  }

  function render() {
    var panel = byId("panel");
    if (panel) panel.hidden = stored !== null && !reopened;
    var settings = byId("settings");
    if (settings) settings.hidden = false;
  }

  function showError(visible) {
    var error = byId("error");
    if (error) error.hidden = !visible;
  }

  function persist(value) {
    try {
      localStorage.setItem(KEY, value);
      return localStorage.getItem(KEY) === value;
    } catch (_e) {
      return false;
    }
  }

  function choose(value) {
    var saved = persist(value);
    if (value === "rejected") {
      stop();
      if (!saved) {
        // A session marker blocks a stale grant after reload.
        try {
          sessionStorage.setItem(SESSION_KEY, "1");
          saved = sessionStorage.getItem(SESSION_KEY) === "1";
        } catch (_e) {
          saved = false;
        }
      }
    } else if (saved) {
      try { sessionStorage.removeItem(SESSION_KEY); } catch (_e) { /* explicit acceptance stands */ }
    }
    showError(!saved);
    if (!saved) {
      reopened = true;
      render();
      return;
    }
    var wasReopened = reopened;
    stored = value;
    reopened = false;
    render();
    // The panel held the focus: return it to the control that opened it.
    var settings = byId("settings");
    if (wasReopened && settings && settings.focus) settings.focus();
    if (value === "rejected") {
      if (started) window.location.reload();
    } else if (!started) {
      start();
    } else {
      // Accepting again after a rejection that could not be stored.
      window[disableKey] = false;
      window.gtag("consent", "update", { analytics_storage: "granted" });
    }
  }

  function close() {
    if (stored === null) return;
    reopened = false;
    render();
    var settings = byId("settings");
    if (settings && settings.focus) settings.focus();
  }

  function bind() {
    var accept = byId("accept");
    var reject = byId("reject");
    var settings = byId("settings");
    var panel = byId("panel");
    if (accept) accept.addEventListener("click", function () { choose("accepted"); });
    if (reject) reject.addEventListener("click", function () { choose("rejected"); });
    if (settings) settings.addEventListener("click", function () {
      reopened = true;
      render();
      if (panel && panel.focus) panel.focus();
    });
    if (panel) panel.addEventListener("keydown", function (event) {
      if (event.key === "Escape") close();
    });
    render();
  }

  // Another tab changed the choice: stop here too.
  window.addEventListener("storage", function (event) {
    if (event.key !== KEY || event.newValue === "accepted") return;
    stored = event.newValue === "rejected" ? "rejected" : null;
    if (started) {
      stop();
      window.location.reload();
    } else {
      render();
    }
  });

  if (stored === "accepted") start();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
`;
}
