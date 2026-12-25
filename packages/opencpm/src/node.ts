export function nodeModules(caller: string) {
  const host = globalThis.process;
  if (!host?.getBuiltinModule) throw new Error(`${caller} needs Node`);
  return { fs: host.getBuiltinModule("node:fs"), path: host.getBuiltinModule("node:path"), util: host.getBuiltinModule("node:util") };
}
