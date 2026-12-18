import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { DOCS } from "../gen/generate.ts";
import { DOCS_JSON } from "../gen/pages.ts";

test("the site serves its own Geist file, the build that has the alternates geist.css turns on", () => {
  const settings: unknown = JSON.parse(readFileSync(DOCS_JSON, "utf8"));
  assert.ok(typeof settings === "object" && settings !== null && "fonts" in settings);
  const { fonts } = settings;
  assert.ok(typeof fonts === "object" && fonts !== null && "source" in fonts && typeof fonts.source === "string");
  const file = join(DOCS, fonts.source);
  assert.ok(existsSync(file), `${fonts.source} is not in docs/`);
  assert.ok(existsSync(join(dirname(file), "LICENSE.txt")), "the font's license is not beside it");
});
