/**
 * Local token helper for agents that publish through the stdio MCP server.
 *
 *   tsx mcp/token-helper.ts login   # once: device flow, the account owner approves in a browser
 *   tsx mcp/token-helper.ts token   # prints a fresh access token (used as PAGES_TOKEN_COMMAND)
 *
 * Uses the public Auth Arcana client `pages-arcana-web` (no client secret).
 * The rotating refresh token is kept in a file readable only by the user
 * (default ~/.config/pages-arcana/refresh-token, mode 0600). Nothing secret is
 * printed except the access token on stdout for `token`, which the MCP server
 * reads and keeps out of tool inputs and results.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ISSUER = process.env.AUTH_ISSUER ?? "https://auth.arcanada.ai";
const CLIENT_ID = "pages-arcana-web";
const RESOURCE = process.env.PAGES_RESOURCE ?? "https://pages.arcanada.ai";
const SCOPE = "openid offline_access pages:read pages:write pages:share";
const STORE =
  process.env.PAGES_REFRESH_TOKEN_FILE ??
  path.join(os.homedir(), ".config", "pages-arcana", "refresh-token");

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  error?: string;
  error_description?: string;
};

async function post(url: string, form: Record<string, string>): Promise<{ status: number; json: any }> {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(form).toString()
  });
  return { status: resp.status, json: await resp.json().catch(() => ({})) };
}

export function saveRefreshToken(token: string, file = STORE): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, token, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

async function login(): Promise<void> {
  const auth = await post(`${ISSUER}/oidc/device/auth`, { client_id: CLIENT_ID, scope: SCOPE, resource: RESOURCE });
  if (auth.status !== 200 || !auth.json.device_code) {
    throw new Error(`device authorization failed: ${auth.json.error ?? auth.status}`);
  }
  process.stderr.write(
    `Open ${auth.json.verification_uri_complete ?? auth.json.verification_uri} and approve` +
      (auth.json.user_code ? ` (code ${auth.json.user_code})` : "") +
      `. Waiting...\n`
  );
  let interval = Number(auth.json.interval ?? 5);
  const deadline = Date.now() + Number(auth.json.expires_in ?? 600) * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval * 1000));
    const tok = await post(`${ISSUER}/oidc/token`, {
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: auth.json.device_code,
      client_id: CLIENT_ID,
      resource: RESOURCE
    });
    const body = tok.json as TokenResponse;
    if (body.error === "authorization_pending") continue;
    if (body.error === "slow_down") {
      interval += 5;
      continue;
    }
    if (!body.refresh_token) {
      throw new Error(`token exchange failed: ${body.error ?? tok.status}; was offline_access approved?`);
    }
    saveRefreshToken(body.refresh_token);
    process.stderr.write(`Signed in. Refresh token stored in ${STORE} (mode 0600).\n`);
    return;
  }
  throw new Error("device code expired before approval");
}

async function token(): Promise<void> {
  if (!fs.existsSync(STORE)) throw new Error(`no refresh token at ${STORE}; run: tsx mcp/token-helper.ts login`);
  const refresh = fs.readFileSync(STORE, "utf8").trim();
  const tok = await post(`${ISSUER}/oidc/token`, {
    grant_type: "refresh_token",
    refresh_token: refresh,
    client_id: CLIENT_ID,
    resource: RESOURCE
  });
  const body = tok.json as TokenResponse;
  if (!body.access_token) {
    throw new Error(`refresh failed: ${body.error ?? tok.status}; run login again`);
  }
  // Refresh tokens rotate: persist the new one before handing out the access token.
  if (body.refresh_token) saveRefreshToken(body.refresh_token);
  process.stdout.write(`${body.access_token}\n`);
}

const isMain = process.argv[1]?.endsWith("token-helper.ts") || process.argv[1]?.endsWith("token-helper.js");
if (isMain) {
  const cmd = process.argv[2];
  const run = cmd === "login" ? login : cmd === "token" ? token : undefined;
  if (!run) {
    process.stderr.write("usage: token-helper (login|token)\n");
    process.exit(2);
  }
  run().catch((err: Error) => {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  });
}
