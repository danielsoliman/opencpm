import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { generatedFiles } from "../gen/generate.ts";
import { copied, own } from "../gen/parts.ts";
import { NEVER, ownText, voiceHits } from "../gen/voice.ts";
import { HANDWRITTEN, proseOf, readPage } from "./samples.ts";

describe("the site's own words are a scheduler's words", () => {
  for (const [path, parts] of Object.entries(generatedFiles())) {
    test(path, () => {
      assert.deepEqual(voiceHits(ownText(parts)), [], `docs/${path}`);
    });
  }
  for (const path of HANDWRITTEN) {
    test(path, () => {
      assert.deepEqual(voiceHits(proseOf(readPage(path))), [], `docs/${path}`);
    });
  }
});

describe("the voice check", () => {
  test("catches every word the site never writes", () => {
    const planted = {
      task: "Each task has a duration.",
      dependency: "Every dependency is finish to start.",
      slack: "The slack is two days.",
      deadline: "Hold the deadline.",
      graph: "The graph shows the logic.",
      DAG: "The schedule is a DAG.",
    } satisfies Record<(typeof NEVER)[number]["word"], string>;
    for (const [word, sentence] of Object.entries(planted)) {
      assert.equal(voiceHits(sentence).length, 1, word);
    }
  });

  test("names the word and what to write instead", () => {
    assert.deepEqual(voiceHits("Two dependencies."), ['"dependencies" (never dependency): write relationship, or logic']);
  });

  test("lets P6's own Task Dependent through", () => {
    assert.deepEqual(voiceHits("A Resource Dependent activity is now Task Dependent."), []);
  });

  test("reads a hand-written page outside its code blocks", () => {
    assert.deepEqual(voiceHits(proseOf("Each activity.\n\n```text Output\none task\n```\n")), []);
    assert.equal(voiceHits(proseOf("Each task.\n")).length, 1);
  });

  test("reads only the site's own words, never copied text", () => {
    assert.deepEqual(voiceHits(ownText([own("Each activity "), copied("task ")])), []);
  });
});
