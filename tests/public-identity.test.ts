import { describe, expect, it } from "vitest";
import { buildLandingHtml } from "../src/api/landing.js";
import { loadConfig } from "../src/config.js";
import { buildLlmsTxt } from "../src/api/llms.js";

// Who runs the service, whose project it is and how to write stay on the start page.
const EXPECTED = [
  ["en", "A project of the Laboratory of Autonomous Systems and Technologies (LAST)", "Operator: Pavel Valentov, an individual; the company is not yet incorporated (registration pending)"],
  ["ru", "Проект Лаборатории Автономных Систем и Технологий (LAST)", "Оператор: Павел Валентов, физическое лицо; компания ещё не зарегистрирована (регистрация в процессе)"],
  ["zh-Hans", "自主系统与技术实验室（LAST）的项目", "运营者：Pavel Valentov（个人）；公司尚未注册（注册办理中）"],
] as const;

describe("start page identity", () => {
  it.each(EXPECTED)("%s names the laboratory, the operator and the contact", (lang, lab, operator) => {
    const html = buildLandingHtml(loadConfig(), lang);
    expect(html).toContain(`<a href="https://arcanada.ai/${lang}/">${lab}</a>`);
    expect(html).toContain('<a href="mailto:mail@arcanada.ai">mail@arcanada.ai</a>');
    expect(html).toContain(operator);
    expect(html).not.toMatch(/Arcanada ecosystem|экосистемы Arcanada|Arcanada 生态/);
    const graph = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1])["@graph"];
    expect(graph.map((node: { "@type": string }) => node["@type"])).toEqual(["Organization", "WebSite", "SoftwareApplication"]);
  });
});

describe("llms.txt and the mail address", () => {
  it("serves llms.txt as plain text on the control origin", async () => {
    const text = buildLlmsTxt("https://arcanada.page");
    for (const needle of ["# Pages Arcana", "Arcanada, the Laboratory of Autonomous Systems and Technologies (LAST)", "https://arcanada.ai/en/", "mail@arcanada.ai", "https://github.com/Arcanada-one/pages-arcana", "Free beta", "https://arcanada.page/en/"]) {
      expect(text).toContain(needle);
    }
  });
  it.each(["en", "ru", "zh-Hans"] as const)("%s keeps the address readable without JavaScript", (lang) => {
    const html = buildLandingHtml(loadConfig(), lang);
    expect(html).toMatch(/<body[^>]*>\s*<!--email_off-->/);
    expect(html).toContain("<!--/email_off-->");
  });
});
