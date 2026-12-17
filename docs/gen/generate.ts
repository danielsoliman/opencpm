import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { commandPages } from "./commandPages.ts";
import { joinParts, type Part } from "./parts.ts";
import { changelogPage, diagnosticsPage, languagePage, libraryPage, limitationsPage, llmsText, logo, REPO } from "./pages.ts";
import { runOpencpm, withRunFolder } from "./run.ts";

export const DOCS = join(import.meta.dirname, "..");
export const GENERATE_COMMAND = "pnpm docs:generate";

export const generatedFiles = (): Record<string, readonly Part[]> => ({
  "language.md": languagePage(),
  "library.md": libraryPage(),
  "diagnostics.md": diagnosticsPage(),
  "limitations.md": limitationsPage(),
  "changelog.mdx": changelogPage(),
  "logo/mark.svg": logo(),
  "llms.txt": llmsText(),
  ...commandPages(),
});

const CALCULATED_EXAMPLE = "examples/clinic/calculated.json";

const calculatedExample = (): string => withRunFolder((folder) => runOpencpm(["schedule", "clinic"], folder).stdout);

if (import.meta.main) {
  for (const [path, parts] of Object.entries(generatedFiles())) {
    const file = join(DOCS, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, joinParts(parts));
  }
  writeFileSync(join(REPO, CALCULATED_EXAMPLE), calculatedExample());
  console.log(`Wrote the generated pages in ${DOCS}, and ${CALCULATED_EXAMPLE}`);
}
