// Unit tests for the executor's pure command generation. Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { planDeploy, planRollback } from "./drivers/static-hostinger.mjs";
import { toCommands, renderCommands, runPlan, materializeSecrets } from "./executor.mjs";

const conn = {
  host: "1.2.3.4",
  port: 65002,
  username: "u123",
  webroot: "public_html",
  auth: "ssh_key",
  transfer: "rsync",
};

test("ssh deploy compiles to ensure_dir + rsync mirror + verify", () => {
  const plan = planDeploy({ connection: conn, sha: "abc123", localDir: "dist" });
  const cmds = toCommands(plan, conn, { keyPath: "/tmp/key" });
  const bins = cmds.map((c) => c.bin);
  assert.deepEqual(bins, ["ssh", "rsync", "ssh"]);

  const rsync = cmds.find((c) => c.bin === "rsync");
  assert.ok(rsync.args.includes("--delete"));
  // mirrors straight into the webroot, NOT a releases/<sha> subdir
  assert.ok(rsync.args.some((a) => a.endsWith("public_html/")));
  assert.ok(!rsync.args.some((a) => a.includes("releases/")));
  assert.ok(rsync.args.some((a) => a.includes("-i /tmp/key")));
});

test("commands never contain the private key material (only the path)", () => {
  const plan = planDeploy({ connection: conn, sha: "abc123", localDir: "dist" });
  const rendered = renderCommands(toCommands(plan, conn, { keyPath: "/tmp/key" }));
  assert.ok(!rendered.includes("BEGIN OPENSSH PRIVATE KEY"));
  assert.ok(rendered.includes("/tmp/key")); // path is fine
});

test("runPlan without execute returns a dry run (no network)", () => {
  const plan = planDeploy({ connection: conn, sha: "abc123", localDir: "dist" });
  const res = runPlan(plan, conn, { keyPath: "/tmp/key" });
  assert.equal(res.dryRun, true);
  assert.equal(res.ok, true);
  assert.ok(Array.isArray(res.commands));
});

// --- FTPS path ---
const ftpsConn = {
  host: "ftp.example.com",
  port: 21,
  username: "u123",
  webroot: "public_html",
  auth: "ftps",
  transfer: "ftps",
};

test("ftps deploy compiles to an lftp mirror with a $FTP_PASSWORD placeholder (never a literal)", () => {
  const plan = planDeploy({ connection: ftpsConn, sha: "abc123", localDir: "dist" });
  const cmds = toCommands(plan, ftpsConn);
  assert.equal(cmds.length, 1);
  assert.equal(cmds[0].bin, "lftp");
  const a = cmds[0].args;
  assert.deepEqual(a.slice(0, 4), ["-p", "21", "-u", "u123,$FTP_PASSWORD"]);
  assert.equal(a.at(-1), "ftp.example.com"); // host is the last argument
  const script = a[a.indexOf("-e") + 1];
  assert.match(script, /set ftp:ssl-force true/);
  assert.match(script, /mirror -R --delete dist public_html; quit/);
  assert.deepEqual(cmds[0]._secretEnv, ["FTP_PASSWORD"]);
  // the dry-run render shows the placeholder, never a value
  assert.ok(renderCommands(cmds).includes("$FTP_PASSWORD"));
});

test("ftps uses the configured port, not a hardcoded 21", () => {
  const conn2 = { ...ftpsConn, port: 2121 };
  const cmds = toCommands(planDeploy({ connection: conn2, localDir: "dist" }), conn2);
  assert.deepEqual(cmds[0].args.slice(0, 2), ["-p", "2121"]);
});

test("materializeSecrets swaps the real password in at run time, special characters intact", () => {
  const cmds = toCommands(planDeploy({ connection: ftpsConn, localDir: "dist" }), ftpsConn);
  const pw = "p@ss;w0rd $x 'q' \"d\",1";
  const args = materializeSecrets(cmds[0], { FTP_PASSWORD: pw });
  assert.equal(args[3], `u123,${pw}`);
  // the original command is untouched (so a later dry-run render can't leak it)
  assert.equal(cmds[0].args[3], "u123,$FTP_PASSWORD");
});

test("materializeSecrets fails clearly when the password is missing", () => {
  const cmds = toCommands(planDeploy({ connection: ftpsConn, localDir: "dist" }), ftpsConn);
  assert.throws(() => materializeSecrets(cmds[0], {}), /FTP_PASSWORD is not set/);
  assert.throws(() => materializeSecrets(cmds[0], { FTP_PASSWORD: "" }), /FTP_PASSWORD is not set/);
});

test("runPlan with execute stops before spawning when the ftps password is missing", () => {
  const saved = process.env.FTP_PASSWORD;
  delete process.env.FTP_PASSWORD;
  try {
    const plan = planDeploy({ connection: ftpsConn, localDir: "dist" });
    const res = runPlan(plan, ftpsConn, { execute: true });
    assert.equal(res.ok, false);
    assert.match(res.error, /FTP_PASSWORD is not set/);
  } finally {
    if (saved !== undefined) process.env.FTP_PASSWORD = saved;
  }
});

test("ftps rejects remote paths with shell/script metacharacters", () => {
  const bad = { ...ftpsConn, webroot: "public_html; rm -rf /" };
  assert.throws(() => toCommands(planDeploy({ connection: bad, localDir: "dist" }), bad), /unsupported characters/);
});

test("commands without declared secrets are not rewritten", () => {
  const cmds = toCommands(planDeploy({ connection: conn, localDir: "dist" }), conn, { keyPath: "/tmp/k" });
  assert.deepEqual(materializeSecrets(cmds[0], {}), cmds[0].args);
});

test("spa deploy: write_local_file compiles to an in-process local write (marked)", () => {
  const plan = planDeploy({ connection: conn, localDir: "dist", build: { spa: true } });
  const cmds = toCommands(plan, conn, { keyPath: "/tmp/key" });
  const w = cmds[0];
  assert.equal(w.label, "write_local_file dist/.htaccess");
  // carries a local-write marker so runPlan writes it in-process (no spawn)
  assert.equal(w._localWrite.path, "dist/.htaccess");
  assert.match(w._localWrite.content, /RewriteRule \^ index\.html \[L\]/);
});

test("write_local_file actually writes the file when executed", () => {
  const dir = mkdtempSync(join(tmpdir(), "spa-"));
  const plan = planDeploy({ connection: { ...conn, webroot: "public_html" }, localDir: dir, build: { htaccess: "HELLO\n" } });
  // run only the local-write step by executing the plan with execute=true but a fake ssh?
  // Simpler: pull the command and invoke the writer path via runPlan on a plan with just the write.
  const writeOnly = { driver: "hostinger", mode: "ssh-mirror", steps: plan.steps.filter((s) => s.type === "write_local_file") };
  const res = runPlan(writeOnly, conn, { keyPath: "/tmp/key", execute: true });
  assert.equal(res.ok, true);
  assert.equal(readFileSync(join(dir, ".htaccess"), "utf8"), "HELLO\n");
  rmSync(dir, { recursive: true, force: true });
});
