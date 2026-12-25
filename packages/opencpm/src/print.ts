import { nodeModules } from "./node.ts";

export type Output = typeof process.stdout | typeof process.stderr;

export function print(output: Output, text: string): void {
  const { fs } = nodeModules("opencpm");
  if (!fs.fstatSync(output.fd).isFile()) {
    output.write(text);
    return;
  }
  try {
    fs.writeFileSync(output.fd, text);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    output.destroy(error);
  }
}
