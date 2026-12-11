import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ErrorDiagnostic } from "../src/schema/diagnostic.ts";
import { readLines, reportInto } from "../src/parser/lines.ts";

function lexed(source: string) {
  const diagnostics: ErrorDiagnostic[] = [];
  const file = readLines({ path: "a.batten", source }, reportInto(diagnostics, "a.batten"));
  return { file, diagnostics };
}

const codesOf = (source: string) => lexed(source).diagnostics.map((d) => `${d.code}@${"line" in d.where ? d.where.line : "?"}`);

const words = (source: string) => lexed(source).file.blocks.map((b) => [b.header, ...b.properties].map((l) => l.words.map((w) => w.parts)));

describe("indent", () => {
  test("a property line is indented exactly 4 spaces", () => {
    assert.deepEqual(codesOf('A1 "x" 1d\n    preds M1 FS'), []);
  });

  test("a 2- or 3-space indent gives B0107", () => {
    assert.deepEqual(codesOf('A1 "x" 1d\n  preds M1 FS'), ["B0107@2"]);
    assert.deepEqual(codesOf('A1 "x" 1d\n   preds M1 FS'), ["B0107@2"]);
  });

  test("a 5-space or tab indent gives B0107", () => {
    assert.deepEqual(codesOf('A1 "x" 1d\n     preds M1 FS'), ["B0107@2"]);
    assert.deepEqual(codesOf('A1 "x" 1d\n\tpreds M1 FS'), ["B0107@2"]);
  });
});

describe("strings", () => {
  test("the four escapes", () => {
    assert.deepEqual(words('A1 "say \\"hi\\" \\\\ \\n \\t" 1d'), [
      [[[{ quoted: false, text: "A1" }], [{ quoted: true, text: 'say "hi" \\ \n \t' }], [{ quoted: false, text: "1d" }]]],
    ]);
  });

  test("a string left open gives B0108", () => {
    assert.deepEqual(codesOf('A1 "Pour 1d'), ["B0108@1"]);
  });

  test("any other backslash gives B0108", () => {
    assert.deepEqual(codesOf('A1 "a\\q" 1d'), ["B0108@1"]);
  });

  test("a string joins the bare text around it into one word", () => {
    assert.deepEqual(words('wbs "BLDG A".FDN\n    codes Area="North Lot"'), [
      [
        [[{ quoted: false, text: "wbs" }], [{ quoted: true, text: "BLDG A" }, { quoted: false, text: ".FDN" }]],
        [[{ quoted: false, text: "codes" }], [{ quoted: false, text: "Area=" }, { quoted: true, text: "North Lot" }]],
      ],
    ]);
  });

  test("the properties under a header with a bad string are skipped, not orphaned", () => {
    assert.deepEqual(codesOf('A1 "Pour 1d\n    preds M1 FS'), ["B0108@1"]);
  });
});

describe("property lines with no header", () => {
  test("a property line at the top of a file gives B0110", () => {
    assert.deepEqual(codesOf('    preds M1 FS\nA1 "x" 1d'), ["B0110@1"]);
  });
});

describe("comments", () => {
  test("# on its own line gives B0904", () => {
    assert.deepEqual(codesOf('# note\nA1 "x" 1d'), ["B0904@1"]);
  });

  test("# after a line gives B0904", () => {
    assert.deepEqual(codesOf('A1 "x" 1d # note'), ["B0904@1"]);
  });

  test("# inside a string is text", () => {
    assert.deepEqual(codesOf('A1 "Phase #2" 1d'), []);
    assert.equal(lexed('A1 "Phase #2" 1d').file.blocks[0]?.header.words[1]?.parts[0]?.text, "Phase #2");
  });
});

describe("blank lines and empty files", () => {
  test("blank lines between property lines are accepted", () => {
    const { file, diagnostics } = lexed('A1 "x" 1d\n    preds M1 FS\n\n   \n    calendar 6day\n');
    assert.deepEqual(diagnostics, []);
    assert.equal(file.blocks[0]?.properties.length, 2);
  });

  test("an empty file is accepted and adds nothing", () => {
    for (const source of ["", "\n\n", "   \n"]) {
      const { file, diagnostics } = lexed(source);
      assert.deepEqual(diagnostics, []);
      assert.deepEqual(file.blocks, []);
    }
  });

  test("Windows line ends read the same", () => {
    assert.deepEqual(words('A1 "x" 1d\r\n    preds M1 FS\r\n'), words('A1 "x" 1d\n    preds M1 FS\n'));
  });
});

describe("file kind", () => {
  test("the first non-blank line decides the kind", () => {
    assert.equal(lexed('\nproject "Clinic"').file.kind, "project");
    assert.equal(lexed('calendar 5day "Standard"').file.kind, "calendar");
    assert.equal(lexed('wbs SITE "Sitework"').file.kind, "activities");
    assert.equal(lexed('A1 "x" 1d\nproject "Clinic"').file.kind, "activities");
    assert.equal(lexed("").file.kind, "activities");
  });

  test("a comment line doesn't decide the kind", () => {
    assert.equal(lexed('# note\nproject "Clinic"').file.kind, "project");
  });
});

test("each line keeps its number and its trimmed text for diagnostics", () => {
  const { diagnostics } = lexed('\n\nA1 "x" 1d\n  preds M1 FS   ');
  assert.deepEqual(diagnostics, [
    { code: "B0107", where: { file: "a.batten", line: 4 }, text: "preds M1 FS", message: "Indent property lines by exactly 4 spaces" },
  ]);
});
