import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript-6";

const PACKAGE = join(import.meta.dirname, "..");
const REPO = join(PACKAGE, "../..");
const REPORT = "packages/opencpm/opencpm.api.md";
const REPORT_AS_MODULE = join(PACKAGE, "opencpm.api.ts");

export type ApiPath = string & { readonly __brand: "ApiPath" };

export type Item = {
  readonly name: ApiPath;
  readonly paths: readonly ApiPath[];
  readonly type: string;
  readonly values: ReadonlySet<string>;
};

export type Change =
  | { readonly kind: "added" | "removed"; readonly item: ApiPath; readonly paths: readonly ApiPath[] }
  | { readonly kind: "retyped"; readonly item: ApiPath; readonly from: string; readonly to: string }
  | { readonly kind: "value added" | "value removed"; readonly value: string; readonly items: readonly ApiPath[] };

export type Bump = "breaking" | "addition" | "none";

export type Comparison = { readonly changes: readonly Change[]; readonly bump: Bump };

export const committedReport = (): string => readFileSync(join(REPO, REPORT), "utf8");

export const reportAt = (tag: string): string => execFileSync("git", ["show", `${tag}:${REPORT}`], { cwd: REPO, encoding: "utf8" });

function reportAsModule(report: string): string {
  const block = /```ts\n([\s\S]*?)```/.exec(report)?.[1];
  if (block === undefined) throw new Error("The API report has no ts block");
  return block.replace(/^(export )?(const|function) /gm, (line, exported: string | undefined) => `${exported ?? ""}declare ${line.slice(exported?.length ?? 0)}`);
}

const libraryFiles = new Map<string, ts.SourceFile | undefined>();

function programFor(source: string): ts.Program {
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2022,
    lib: ["lib.es2022.d.ts"],
    types: [],
    skipLibCheck: true,
  };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists, readFile } = host;
  host.getSourceFile = (fileName, languageVersion, ...rest) => {
    if (fileName === REPORT_AS_MODULE) return ts.createSourceFile(fileName, source, languageVersion, true);
    if (!libraryFiles.has(fileName)) libraryFiles.set(fileName, getSourceFile(fileName, languageVersion, ...rest));
    return libraryFiles.get(fileName);
  };
  host.fileExists = (fileName) => fileName === REPORT_AS_MODULE || fileExists(fileName);
  host.readFile = (fileName) => (fileName === REPORT_AS_MODULE ? source : readFile(fileName));
  return ts.createProgram([REPORT_AS_MODULE], options, host);
}

const byLength = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

const surfaces = new Map<string, readonly Item[]>();

export function surfaceOf(report: string): readonly Item[] {
  const surface = surfaces.get(report) ?? readSurface(report);
  surfaces.set(report, surface);
  return surface;
}

function readSurface(report: string): Item[] {
  const program = programFor(reportAsModule(report));
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length > 0) {
    const messages = diagnostics.map((d) => `TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
    throw new Error(`The API report doesn't compile: ${messages.join("; ")}`);
  }
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(REPORT_AS_MODULE)!;

  const inLibrary = (node: ts.Node) => program.isSourceFileDefaultLibrary(node.getSourceFile());
  const declarationId = (node: ts.Node) => {
    const file = node.getSourceFile();
    return `${file === source ? "report" : file.fileName.split("node_modules/").pop()}:${node.getStart()}`;
  };
  const membersOf = (types: readonly ts.Type[]) => [...new Set(types.flatMap((t) => (t.isUnion() ? t.types : [t])))];
  const objectFlags = (t: ts.Type) => (t.flags & ts.TypeFlags.Object ? (t as ts.ObjectType).objectFlags : 0);
  const isList = (t: ts.Type) => checker.isArrayType(t) || checker.isTupleType(t);
  const isReadonlyList = (t: ts.Type) => (checker.isTupleType(t) ? ((t as ts.TypeReference).target as ts.TupleType).readonly : t.symbol?.name === "ReadonlyArray");
  const isBuiltIn = (t: ts.Type) =>
    !!(t.flags & ts.TypeFlags.Object) && !(objectFlags(t) & ts.ObjectFlags.Mapped) && !isList(t) && !!t.symbol?.declarations?.length && t.symbol.declarations.every(inLibrary);
  const isFunction = (t: ts.Type) => !isBuiltIn(t) && t.getCallSignatures().length > 0;
  const isShape = (t: ts.Type) => !isList(t) && !isBuiltIn(t) && !isFunction(t) && !!(t.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection));
  const isLiteral = (t: ts.Type) => !!(t.flags & (ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral | ts.TypeFlags.BooleanLiteral | ts.TypeFlags.BigIntLiteral | ts.TypeFlags.EnumLiteral));
  const primitivesOf = (t: ts.Type) => (t.isIntersection() ? t.types.filter((part) => !(part.flags & ts.TypeFlags.Object)) : []);
  const typeArgumentsOf = (t: ts.Type) => t.aliasTypeArguments ?? (objectFlags(t) & ts.ObjectFlags.Reference ? checker.getTypeArguments(t as ts.TypeReference) : []);

  const describe = (t: ts.Type): string => {
    if (isLiteral(t)) return `${checker.typeToString(checker.getBaseTypeOfLiteralType(t))} literal`;
    if (isList(t)) return isReadonlyList(t) ? "readonly array" : "array";
    if (isBuiltIn(t)) return t.symbol.name;
    if (isFunction(t)) return "function";
    if (primitivesOf(t).length > 0) return primitivesOf(t).map(describe).sort().join(" & ");
    if (isShape(t)) return "object";
    return checker.typeToString(t);
  };
  const isBothBooleans = (members: readonly ts.Type[]) => {
    const booleans = new Set(members.filter((t) => t.flags & ts.TypeFlags.BooleanLiteral).map((t) => checker.typeToString(t)));
    return booleans.has("true") && booleans.has("false");
  };
  const typeTextOf = (members: readonly ts.Type[]) => {
    const boolean = isBothBooleans(members);
    return [...new Set(members.map((t) => (boolean && t.flags & ts.TypeFlags.BooleanLiteral ? "boolean" : describe(t))))].sort().join(" | ");
  };
  const valuesOf = (members: readonly ts.Type[]) => {
    const boolean = isBothBooleans(members);
    return new Set(members.filter((t) => isLiteral(t) && !(boolean && t.flags & ts.TypeFlags.BooleanLiteral)).map((t) => checker.typeToString(t)));
  };

  type Entry = { readonly path: ApiPath; readonly declaration: string; readonly type: string; readonly values: ReadonlySet<string> };
  const entries: Entry[] = [];

  const visit = (types: readonly ts.Type[], path: string, routeDeclaration: string, route: ReadonlySet<ts.Type>) => {
    const members = membersOf(types);
    entries.push({ path: path as ApiPath, declaration: routeDeclaration, type: typeTextOf(members), values: valuesOf(members) });
    const aliases = members.map((t) => t.aliasSymbol?.declarations?.[0]).filter((d): d is ts.Declaration => d !== undefined && !inLibrary(d));
    const declaration = members.length === 1 && aliases.length === 1 ? declarationId(aliases[0]!) : routeDeclaration;
    const unseen = members.filter((t) => !route.has(t));
    const next = new Set([...route, ...unseen]);

    const elements = unseen.filter(isList).flatMap((t) => checker.getTypeArguments(t as ts.TypeReference));
    if (elements.length > 0) visit(elements, `${path}[]`, `${declaration}[]`, next);
    for (const builtIn of unseen.filter(isBuiltIn)) {
      typeArgumentsOf(builtIn).forEach((argument, i) => visit([argument], `${path}<${i}>`, `${declaration}<${i}>`, next));
    }
    for (const signature of unseen.filter(isFunction).flatMap((t) => t.getCallSignatures())) {
      signature.getParameters().forEach((parameter, i) => visit([checker.getTypeOfSymbol(parameter)], `${path}(${i}:${parameter.name})`, `${declaration}(${i})`, next));
      visit([signature.getReturnType()], `${path}()`, `${declaration}()`, next);
    }

    const properties = new Map<string, { types: ts.Type[]; declarations: Set<string> }>();
    const lookups = new Map<string, ts.Type[]>();
    for (const shape of unseen.filter(isShape)) {
      for (const property of checker.getPropertiesOfType(shape)) {
        const declarations = property.declarations ?? [];
        if (declarations.length > 0 && declarations.every(inLibrary)) continue;
        const name = checker.symbolToString(property);
        const entry = properties.get(name) ?? { types: [], declarations: new Set<string>() };
        entry.types.push(checker.getTypeOfSymbol(property));
        entry.declarations.add(declarations[0] === undefined ? `${declaration}.${name}` : declarationId(declarations[0]));
        properties.set(name, entry);
      }
      for (const info of checker.getIndexInfosOfType(shape)) {
        if (info.declaration !== undefined && inLibrary(info.declaration)) continue;
        const key = checker.typeToString(info.keyType);
        lookups.set(key, [...(lookups.get(key) ?? []), info.type]);
      }
    }
    for (const [name, property] of properties) visit(property.types, `${path}.${name}`, [...property.declarations].sort().join("+"), next);
    for (const [key, lookup] of lookups) visit(lookup, `${path}[${key}]`, `${declaration}[${key}]`, next);
  };

  for (const symbol of checker.getExportsOfModule(checker.getSymbolAtLocation(source)!)) {
    const declaration = symbol.declarations![0]!;
    const isTypeName = ts.isTypeAliasDeclaration(declaration) || ts.isInterfaceDeclaration(declaration);
    visit([isTypeName ? checker.getDeclaredTypeOfSymbol(symbol) : checker.getTypeOfSymbol(symbol)], symbol.name, declarationId(declaration), new Set());
  }

  const items = new Map<string, { paths: ApiPath[]; type: string; values: Set<string> }>();
  for (const entry of entries) {
    const key = `${entry.declaration}|${entry.type}`;
    const item = items.get(key) ?? { paths: [], type: entry.type, values: new Set<string>() };
    item.paths.push(entry.path);
    for (const value of entry.values) item.values.add(value);
    items.set(key, item);
  }
  return [...items.values()]
    .map(({ paths, type, values }) => {
      const sorted = [...new Set(paths)].sort(byLength);
      return { name: sorted[0]!, paths: sorted, type, values };
    })
    .sort((a, b) => byLength(a.name, b.name));
}

const isUnder = (path: string, parent: string) => path.length > parent.length && path.startsWith(parent) && ".[<(".includes(path[parent.length]!);

const shortest = (paths: Iterable<ApiPath>) => [...paths].sort(byLength)[0]!;

export function compareSurfaces(old: readonly Item[], now: readonly Item[]): Comparison {
  const oldByPath = new Map(old.flatMap((item) => item.paths.map((path) => [path, item] as const)));
  const nowByPath = new Map(now.flatMap((item) => item.paths.map((path) => [path, item] as const)));
  const changes: Change[] = [];
  const values = new Map<string, { kind: "value added" | "value removed"; value: string; items: Set<ApiPath> }>();
  const noteValue = (kind: "value added" | "value removed", value: string, name: ApiPath) => {
    const entry = values.get(`${kind} ${value}`) ?? { kind, value, items: new Set<ApiPath>() };
    entry.items.add(name);
    values.set(`${kind} ${value}`, entry);
  };
  for (const path of oldByPath.keys()) if (!nowByPath.has(path)) changes.push({ kind: "removed", item: path, paths: [path] });
  for (const path of nowByPath.keys()) if (!oldByPath.has(path)) changes.push({ kind: "added", item: path, paths: [path] });
  for (const before of old) {
    for (const after of new Set(before.paths.map((path) => nowByPath.get(path)).filter((match) => match !== undefined))) {
      const name = shortest(before.paths.filter((path) => after.paths.includes(path)));
      if (after.type !== before.type) {
        changes.push({ kind: "retyped", item: name, from: before.type, to: after.type });
        continue;
      }
      for (const value of before.values) if (!after.values.has(value)) noteValue("value removed", value, name);
      for (const value of after.values) if (!before.values.has(value)) noteValue("value added", value, name);
    }
  }

  const isImplied = (change: Change) =>
    (change.kind === "added" || change.kind === "removed") && changes.some((other) => other.kind === change.kind && isUnder(change.item, other.item));
  const byItem = new Map<string, { kind: "added" | "removed"; paths: ApiPath[] }>();
  const others: Change[] = [];
  for (const change of changes.filter((c) => !isImplied(c))) {
    if (change.kind !== "added" && change.kind !== "removed") {
      others.push(change);
      continue;
    }
    const item = (change.kind === "removed" ? oldByPath : nowByPath).get(change.item)!;
    const key = `${change.kind} ${item.name}`;
    const group = byItem.get(key) ?? { kind: change.kind, paths: [] };
    group.paths.push(change.item);
    byItem.set(key, group);
  }
  const reported: Change[] = [
    ...[...byItem.values()].map(({ kind, paths }) => ({ kind, item: shortest(paths), paths: paths.sort(byLength) })),
    ...others,
    ...[...values.values()].map(({ kind, value, items }) => ({ kind, value, items: [...items].sort(byLength) })),
  ];

  const bump: Bump = reported.some((c) => c.kind === "removed" || c.kind === "retyped" || c.kind === "value removed") ? "breaking" : reported.length > 0 ? "addition" : "none";
  return { changes: reported, bump };
}
