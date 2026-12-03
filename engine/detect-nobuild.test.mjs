import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveNoBuildOutput, shouldStage, stageStatic, NOBUILD_FOLDERS } from "../tools/detect-output.mjs";

test("index.html at the repo root -> publish the (staged) root", () => {
  const r = resolveNoBuildOutput({ hasRootIndex: true, foldersWithIndex: ["docs"] });
  assert.deepEqual({ dir: r.dir, stage: r.stage }, { dir: ".", stage: true });
});

test("no root index but a known folder has one -> that folder, not staged", () => {
  const r = resolveNoBuildOutput({ hasRootIndex: false, foldersWithIndex: ["docs", "public"] });
  assert.deepEqual({ dir: r.dir, stage: r.stage }, { dir: "public", stage: false }); // public outranks docs
});

test("folder preference follows NOBUILD_FOLDERS order", () => {
  const r = resolveNoBuildOutput({ hasRootIndex: false, foldersWithIndex: [...NOBUILD_FOLDERS].reverse() });
  assert.equal(r.dir, NOBUILD_FOLDERS[0]);
});

test("nothing to publish -> throws instead of guessing", () => {
  assert.throws(() => resolveNoBuildOutput({ hasRootIndex: false, foldersWithIndex: [] }), /no index\.html/);
});

test("shouldStage excludes repo/CI files at the top level but keeps site files", () => {
  for (const bad of [".git", ".github", ".gitignore", "node_modules", "deploy.project.yaml", "package.json", "README.md", "readme", "LICENSE", "CHANGELOG.md", "_publish", "_platform"]) {
    assert.equal(shouldStage(bad), false, bad);
  }
  for (const good of ["index.html", "style.css", "img", "img/logo.png", ".htaccess", ".well-known", "about/index.html", "docs/README.md"]) {
    assert.equal(shouldStage(good), true, good);
  }
});

test("shouldStage drops nested .git/node_modules/.DS_Store anywhere", () => {
  assert.equal(shouldStage("a/b/node_modules/x.js"), false);
  assert.equal(shouldStage("a/.DS_Store"), false);
});

test("stageStatic copies only the website, into a folder inside the repo", () => {
  const root = mkdtempSync(join(tmpdir(), "stage-"));
  try {
    const w = (p, c = "x") => { mkdirSync(join(root, p, ".."), { recursive: true }); writeFileSync(join(root, p), c); };
    w("index.html"); w("style.css"); w("img/a.png"); w(".htaccess"); w("about/index.html");
    w("README.md"); w("package.json"); w("deploy.project.yaml");
    w(".github/workflows/deploy.yml"); w(".git/config"); w("node_modules/m/i.js"); w("_platform/e.mjs");

    const dest = join(root, "_publish");
    stageStatic(root, dest);

    const listing = (d, p = "") => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? listing(join(d, e.name), `${p}${e.name}/`) : [`${p}${e.name}`]).sort();
    assert.deepEqual(listing(dest), [".htaccess", "about/index.html", "img/a.png", "index.html", "style.css"]);
    assert.ok(!existsSync(join(dest, "_publish"))); // never copies itself into itself
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("stageStatic recreates the destination so stale files cannot leak into a deploy", () => {
  const root = mkdtempSync(join(tmpdir(), "stage-"));
  try {
    writeFileSync(join(root, "index.html"), "new");
    mkdirSync(join(root, "_publish"));
    writeFileSync(join(root, "_publish", "stale.html"), "old");
    stageStatic(root, join(root, "_publish"));
    assert.deepEqual(readdirSync(join(root, "_publish")), ["index.html"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
