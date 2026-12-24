import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { isForkPullRequest } from "./fork-pull-request.mjs";

const PRIVATE_FILES = {
  FORBIDDEN_WORDS: {
    name: "forbidden-words.txt",
    pathVariable: "OPENCPM_FORBIDDEN_WORDS",
    unchecked: "the repo's files can't be checked for client names",
    contents: (secret) => `${secret}\n`,
  },
  P6_SCHEMA: {
    name: "p6apibo.xsd",
    pathVariable: "OPENCPM_P6_SCHEMA",
    unchecked: "the P6 XML exports can't be checked against P6's XML schema",
    contents: (secret) => gunzipSync(Buffer.from(secret, "base64")),
  },
};

const secretName = process.argv[2];
const file = PRIVATE_FILES[secretName];
if (file === undefined) throw new Error(`Name one of ${Object.keys(PRIVATE_FILES).join(", ")}, not ${secretName}`);

const secret = process.env[secretName];
if (secret) {
  const path = join(process.env.RUNNER_TEMP, file.name);
  writeFileSync(path, file.contents(secret));
  appendFileSync(process.env.GITHUB_ENV, `${file.pathVariable}=${path}\n`);
} else if (isForkPullRequest(process.env)) {
  console.log(`::notice::A pull request from a fork can't read the ${secretName} secret, so ${file.unchecked} here. They are checked when the change reaches main.`);
} else {
  console.log(`::error::The ${secretName} secret is missing, so ${file.unchecked}.`);
  process.exitCode = 1;
}
