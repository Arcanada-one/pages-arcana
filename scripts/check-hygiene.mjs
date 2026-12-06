#!/usr/bin/env node
/**
 * Public-surface hygiene & repository integrity check for Pages Arcana.
 * Rejects forbidden internal SDLC taxonomy IDs, secret tokens, CLAUDE.md,
 * package-lock.json, symlinks, and private mesh IP literals.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const IGNORE_DIRS = new Set([".git", "node_modules", "dist", "coverage", "data", "tmp"]);

const FORBIDDEN_PATTERNS = [
  {
    name: "internal-task-id",
    regex:
      /\b(CONN|AUTH|ARCA|VERD|TRANS|SUP|MUN|LTM|SRCH|DISK|OVER|CONS|VOICE|BILL|CONV|ARGA|EMAIL|INFRA|TUNE|DATA|ROB|WEB|DEV|DEVOPS|CONTENT|RESEARCH|AGENT|BENCH|MAINT|FIN|QA|SEC|AEAS)-\d{4}\b/
  },
  {
    name: "internal-doc-prefix",
    regex: /\b(PRD|creative|plans|insights)-[A-Z]+-\d+\b/
  },
  {
    name: "secret-token",
    regex: /\b(ghp_[A-Za-z0-9]{20,}|mun_sk_[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9]{24,}|arc_pat_[A-Za-z0-9_-]{24,}|AKIA[0-9A-Z]{16})\b/
  },
  {
    name: "private-tailscale-ip",
    regex: /\b100\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\.\d{1,3}\.\d{1,3}\b/
  }
];

const findings = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full);

    if (entry.isSymbolicLink()) {
      findings.push(`symlink forbidden in public repo: ${rel}`);
      continue;
    }
    if (entry.name === "CLAUDE.md") {
      findings.push(`CLAUDE.md is forbidden (use AGENTS.md): ${rel}`);
    }
    if (entry.name === "package-lock.json") {
      findings.push(`package-lock.json is forbidden (use pnpm-lock.yaml): ${rel}`);
    }
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    // Skip binary images
    if (/\.(png|jpg|jpeg|webp|gif|ico)$/i.test(entry.name)) continue;
    // Skip this checker script's own regex definitions
    if (rel === "scripts/check-hygiene.mjs") continue;

    const text = fs.readFileSync(full, "utf8");
    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const rule of FORBIDDEN_PATTERNS) {
        if (rule.regex.test(line)) {
          findings.push(`${rule.name}: ${rel}:${idx + 1}`);
        }
      }
    });
  }
}

walk(ROOT);

if (findings.length > 0) {
  console.error("Public-surface hygiene check FAILED:");
  for (const f of findings) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("Public-surface hygiene check PASSED (0 findings).");
