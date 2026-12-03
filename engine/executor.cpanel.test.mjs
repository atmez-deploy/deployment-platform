// Unit tests for cPanel -> command compilation. Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { planDeploy } from "./drivers/cpanel.mjs";
import { toCommands, renderCommands, materializeSecrets } from "./executor.mjs";

const conn = {
  host: "server.example-host.com",
  port: 2083,
  username: "acctuser",
  apiTokenRef: "CPANEL_API_TOKEN",
  transfer: "ftps",
};
const base = { connection: conn, subdomain: "app", rootDomain: "example.com", docroot: "public_html/app", localDir: "dist" };

test("uapi step compiles to a curl to the cPanel UAPI with token header", () => {
  const cmds = toCommands(planDeploy(base), conn);
  const uapi = cmds.find((c) => c.label.startsWith("uapi"));
  assert.equal(uapi.bin, "curl");
  const url = uapi.args.at(-1);
  assert.match(url, /https:\/\/server\.example-host\.com:2083\/execute\/SubDomain\/addsubdomain/);
  assert.ok(uapi.args.includes("Authorization: cpanel acctuser:$CPANEL_API_TOKEN"));
});

test("ftp creation passes the password from env, never a literal", () => {
  const cmds = toCommands(planDeploy({ ...base, createFtp: true, ftpUser: "app_ftp" }), conn);
  const ftp = cmds.find((c) => c.label.includes("Ftp/add_ftp"));
  const url = ftp.args.at(-1);
  assert.match(url, /password=\$FTP_PASSWORD/);
  assert.ok(!/password=hunter2|secret/i.test(url));
});

test("ftps upload uses lftp mirror with a $FTP_PASSWORD placeholder", () => {
  const cmds = toCommands(planDeploy(base), conn);
  const up = cmds.find((c) => c.label.startsWith("upload"));
  assert.equal(up.bin, "lftp");
  assert.ok(up.args.includes("acctuser,$FTP_PASSWORD"));
  const script = up.args[up.args.indexOf("-e") + 1];
  assert.match(script, /mirror -R --delete dist public_html\/app/);
  assert.equal(up.args.at(-1), "server.example-host.com");
});

test("ftps upload connects on the FTP port (21), not cPanel's 2083 API port", () => {
  const up = toCommands(planDeploy(base), conn).find((c) => c.label.startsWith("upload"));
  assert.deepEqual(up.args.slice(0, 2), ["-p", "21"]);
});

test("uapi commands declare their secrets so runPlan can inject them", () => {
  const cmds = toCommands(planDeploy({ ...base, createFtp: true, ftpUser: "app_ftp" }), conn);
  const sub = cmds.find((c) => c.label.includes("SubDomain"));
  const ftp = cmds.find((c) => c.label.includes("Ftp/add_ftp"));
  assert.deepEqual(sub._secretEnv, ["CPANEL_API_TOKEN"]);
  assert.deepEqual(ftp._secretEnv, ["CPANEL_API_TOKEN", "FTP_PASSWORD"]);
});

test("materializing a uapi command injects the token and URL-encodes the password", () => {
  const cmds = toCommands(planDeploy({ ...base, createFtp: true, ftpUser: "app_ftp" }), conn);
  const ftp = cmds.find((c) => c.label.includes("Ftp/add_ftp"));
  const args = materializeSecrets(ftp, { CPANEL_API_TOKEN: "TOK123", FTP_PASSWORD: "p@ss&w=rd 1" });
  assert.ok(args.includes("Authorization: cpanel acctuser:TOK123"));
  const url = args.at(-1);
  assert.ok(url.endsWith("&password=p%40ss%26w%3Drd%201"), url); // & and = must not split the query
  // the original command still holds placeholders only
  assert.ok(ftp.args.at(-1).endsWith("password=$FTP_PASSWORD"));
});

test("verify curls the https subdomain", () => {
  const cmds = toCommands(planDeploy(base), conn);
  const v = cmds.find((c) => c.label.startsWith("verify"));
  assert.deepEqual(v.args, ["-fsk", "https://app.example.com/", "-o", "/dev/null"]);
});

test("dry-run render contains no token/password material", () => {
  const rendered = renderCommands(toCommands(planDeploy({ ...base, createFtp: true, ftpUser: "app_ftp" }), conn));
  assert.ok(rendered.includes("$CPANEL_API_TOKEN")); // env ref only
  assert.ok(rendered.includes("$FTP_PASSWORD"));
  assert.ok(!/:\s*[A-Z0-9]{20,}/.test(rendered)); // no obvious literal token
});
