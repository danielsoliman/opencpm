import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { calculatedSchema } from "../src/schema/calculated.ts";
import { scheduleSchema } from "../src/schema/schedule.ts";

export const SCHEMAS_FOLDER = join(import.meta.dirname, "..", "schemas");

export function publishedSchemas(): Record<string, string> {
  const write = (schema: z.ZodType, io: "input" | "output") => `${JSON.stringify(z.toJSONSchema(schema, { io }), null, 2)}\n`;
  return {
    "schedule.schema.json": write(scheduleSchema, "input"),
    "calculated.schema.json": write(calculatedSchema, "output"),
  };
}

if (import.meta.main) {
  for (const [name, text] of Object.entries(publishedSchemas())) {
    writeFileSync(join(SCHEMAS_FOLDER, name), text);
  }
}
