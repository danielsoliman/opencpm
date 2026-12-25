import { createRequire } from "node:module";

const fc = createRequire(new URL("../packages/lang/package.json", import.meta.url))("fast-check");

fc.configureGlobal({ seed: Number(process.env.MUTATION_SEED ?? 156), endOnFailure: true });
