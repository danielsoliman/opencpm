import type { Part } from "./parts.ts";

export const NEVER = [
  { word: "task", pattern: /\btasks?\b(?!\s+dependent\b)/gi, instead: "activity" },
  { word: "dependency", pattern: /\bdependenc(?:y|ies)\b/gi, instead: "relationship, or logic" },
  { word: "slack", pattern: /\bslack\b/gi, instead: "float" },
  { word: "deadline", pattern: /\bdeadlines?\b/gi, instead: "constraint, named by its P6 name" },
  { word: "graph", pattern: /\bgraphs?\b/gi, instead: "logic, or logic diagram" },
  { word: "DAG", pattern: /\bDAGs?\b/gi, instead: "logic, or logic diagram" },
] as const;

export const ownText = (parts: readonly Part[]) =>
  parts
    .filter((part) => part.kind === "own")
    .map((part) => part.text)
    .join("\n");

export const voiceHits = (text: string) =>
  NEVER.flatMap(({ word, pattern, instead }) => [...text.matchAll(pattern)].map(([found]) => `"${found}" (never ${word}): write ${instead}`));
