import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { SERVICE_NAME, SERVICE_VERSION } from "../src/version.js";

describe("PA-01 bootstrap integrity", () => {
  it("exports stable service identity", () => {
    expect(SERVICE_NAME).toBe("pages-arcana");
    expect(SERVICE_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("includes required governance and canon artifacts without CLAUDE.md", () => {
    const root = process.cwd();
    for (const file of [
      "README.md",
      "AGENTS.md",
      "PROJECT-CANON.md",
      "auth.dependencies.yaml",
      "SECURITY.md",
      "LICENSE",
      "pnpm-lock.yaml",
      "docs/architecture/overview.md",
      "docs/release-route.md",
      "reports/self-report.json",
      "reports/SELF-REPORT.md"
    ]) {
      expect(fs.existsSync(path.join(root, file)), `missing ${file}`).toBe(true);
    }
    expect(fs.existsSync(path.join(root, "CLAUDE.md"))).toBe(false);
    expect(fs.existsSync(path.join(root, "package-lock.json"))).toBe(false);
  });
});
