import { nodeModules } from "./node.ts";

type FileError = Error & { readonly errno: number; readonly syscall: string; readonly path?: string };

const isFileError = (error: unknown): error is FileError =>
  error instanceof Error && "errno" in error && typeof error.errno === "number" && "syscall" in error && typeof error.syscall === "string";

export class UnusableFile extends Error {}

export function reasonFor(error: unknown): string {
  if (isFileError(error)) return nodeModules("opencpm").util.getSystemErrorMessage(error.errno);
  return error instanceof Error ? error.message : String(error);
}

export function usingFiles<Result>(name: string, use: "read" | "written", work: () => Result): Result {
  try {
    return work();
  } catch (error) {
    if (!isFileError(error)) throw error;
    throw new UnusableFile(`${error.path ?? name} can't be ${use}: ${reasonFor(error)}`);
  }
}
