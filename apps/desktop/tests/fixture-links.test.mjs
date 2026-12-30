import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareFixtureLinks } from "../scripts/fixture-links.mjs";
const names = ["domain", "integrations", "runtime", "store"];
function fixture(t) {
  const root = realpathSync(
    mkdtempSync(join(realpathSync(tmpdir()), "pods-ui-link-test-")),
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dependencies = Object.fromEntries(
    names.map((name) => [`@flock/${name}`, "workspace:*"]),
  );
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "flock-workspace", devDependencies: dependencies }),
  );
  writeFileSync(
    join(root, "pnpm-lock.yaml"),
    names.map((name) => `version: link:packages/${name}`).join("\n"),
  );
  for (const name of names) {
    const dir = join(root, "packages", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: `@flock/${name}`, exports: "./index.js" }),
    );
    writeFileSync(join(dir, "index.js"), "module.exports = {};\n");
  }
  const cli = join(root, "apps/cli");
  mkdirSync(cli, { recursive: true });
  writeFileSync(
    join(cli, "package.json"),
    JSON.stringify({ name: "@flock/cli", dependencies }),
  );
  return root;
}
test("locked workspace aliases resolve only inside the fixture checkout", (t) => {
  const root = fixture(t);
  const entries = prepareFixtureLinks(root);
  assert.equal(entries.length, 8);
  assert.ok(entries.every((entry) => entry.entry.startsWith("packages/")));
  assert.deepEqual(prepareFixtureLinks(root), entries);
});
test("fixture preflight refuses an existing cross-checkout alias without replacing it", (t) => {
  const root = fixture(t);
  const other = fixture(t);
  const scope = join(root, "node_modules/@flock");
  mkdirSync(scope, { recursive: true });
  const alias = join(scope, "domain");
  symlinkSync(join(other, "packages/domain"), alias, "dir");
  assert.throws(
    () => prepareFixtureLinks(root),
    /Unexpected existing fixture package link/,
  );
  assert.equal(realpathSync(alias), join(other, "packages/domain"));
});
test("fixture preflight refuses a nested importer alias that shadows the local workspace", (t) => {
  const root = fixture(t);
  const other = fixture(t);
  const scope = join(root, "apps/cli/node_modules/@flock");
  mkdirSync(scope, { recursive: true });
  const alias = join(scope, "domain");
  symlinkSync(join(other, "packages/domain"), alias, "dir");
  assert.throws(
    () => prepareFixtureLinks(root),
    /Cross-worktree fixture resolution/,
  );
  assert.equal(realpathSync(alias), join(other, "packages/domain"));
});
