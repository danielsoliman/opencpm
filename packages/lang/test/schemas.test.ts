import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SCHEMAS_FOLDER, publishedSchemas } from "../scripts/generate-schemas.ts";

for (const [name, generated] of Object.entries(publishedSchemas())) {
  test(`the committed ${name} is what the zod schema generates (run pnpm --filter @batten/lang generate)`, () => {
    assert.equal(readFileSync(join(SCHEMAS_FOLDER, name), "utf8"), generated);
  });
}
