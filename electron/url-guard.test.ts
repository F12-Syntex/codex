import test from "node:test";
import assert from "node:assert/strict";
import path from "path";
import { isSameApp, isWebUrl, resolveInside } from "./url-guard";

test("only web links open outside the app", () => {
  assert.ok(isWebUrl("https://openrouter.ai/keys"));
  for (const u of ["file:///etc/passwd", "javascript:alert(1)", "ms-settings:", "nope", null]) assert.equal(isWebUrl(u), false);
});

test("navigation stays on the app's own origin", () => {
  assert.ok(isSameApp("app://./wiki.html?x=1", "app://./"));
  assert.ok(!isSameApp("https://example.com", "app://./"));
  assert.ok(!isSameApp("file:///etc/passwd", "app://./"));
});

test("app:// paths can't leave their folder", () => {
  const root = path.resolve("/srv/out");
  assert.equal(resolveInside(root, "/_next/a%20b.js"), path.join(root, "_next", "a b.js"));
  for (const p of ["/..%2f..%2fetc%2fpasswd", "/../x", "/%", "/", "/..%2fout-other/x"]) assert.equal(resolveInside(root, p), null, p);
});
