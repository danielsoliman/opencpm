import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { parseXml } from "../src/read.ts";
import { anonymize, projectIdentity, selectOriginals } from "./anonymize.ts";

export type Regenerated = { fixture: string; original: string; projectId: string; projectNameWords: string[]; bytes: number };

type Folders = { originals: string; fixtures: string; forbidden: readonly string[] };

const fixtureName = (number: number) => `p${String(number).padStart(2, "0")}`;

export function regenerateFixtures({ originals, fixtures, forbidden }: Folders): Regenerated[] {
  return selectOriginals(originals).map((path, i) => {
    const number = i + 1;
    const fixture = fixtureName(number);
    const xml = readFileSync(path, "utf8");
    const { projectName, projectId } = projectIdentity(parseXml(xml));
    const result = anonymize(xml, number, forbidden);
    writeFileSync(join(fixtures, `${fixture}.xml.gz`), gzipSync(Buffer.from(result.xml, "utf8"), { level: 9 }));
    writeFileSync(join(fixtures, `${fixture}.not-read.json`), `${JSON.stringify(result.notRead, null, 2)}\n`);
    return {
      fixture,
      original: relative(originals, path),
      projectId,
      projectNameWords: [...new Set(projectName.split(/[^A-Za-z0-9]+/).filter((word) => word.length >= 3))],
      bytes: Buffer.byteLength(result.xml),
    };
  });
}
