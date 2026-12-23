import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * The production container receives only the environment names the application reads. Before this
 * list existed the whole host env file was passed in, so a secret stayed in the container after the
 * code that used it was gone.
 */
describe("production compose environment", () => {
  const compose = fs.readFileSync("docker-compose.prod.yml", "utf8");
  // Set while the image is built, not by the deployment environment.
  const buildTime = new Set(["BUILD_SHA", "BUILD_COMMIT"]);

  function sources(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? sources(full) : full.endsWith(".ts") ? [full] : [];
    });
  }

  function passedNames(): string[] {
    const block = /\n    environment:\n((?: {6}\S.*\n)+)/.exec(compose);
    expect(block, "environment block of the service").not.toBeNull();
    return block![1]!
      .split("\n")
      .filter(Boolean)
      .map((line) => line.trim().split(":", 1)[0]!);
  }

  it("passes exactly the names the application reads", () => {
    const read = new Set<string>();
    for (const file of sources("src")) {
      for (const m of fs.readFileSync(file, "utf8").matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)) read.add(m[1]!);
    }
    expect(read.size).toBeGreaterThan(40);
    const expected = [...read].filter((name) => !buildTime.has(name)).sort();
    const passed = passedNames().filter((name) => name !== "NODE_ENV").sort();
    expect(passed).toEqual(expected);
  });

  it("never hands over the whole host file or the retired Google sender settings", () => {
    expect(compose).not.toMatch(/^\s*env_file:/m);
    expect(passedNames()).not.toContain("GA4_API_SECRET");
    expect(passedNames()).not.toContain("GA4_MP_ENDPOINT");
  });

  it("takes host values by bare name, so an unset name keeps the application default", () => {
    // `${NAME}` would turn an unset name into an empty string and fail the configuration schema.
    expect(compose.replace("${BUILD_SHA:-dev}", "")).not.toContain("${");
  });
});
