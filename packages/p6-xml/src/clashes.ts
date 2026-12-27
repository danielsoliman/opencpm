import { codeClashes, lengthInP6, type CodeClash, type Diagnostic, type ErrorCode, type Schedule } from "@opencpm/lang";
import { activityCodeItem, activityCodeName, codeValueItem, isBlank, quoted, type CodeNames } from "./items.ts";
import { diagnosticOf, problemAt } from "./p6FileError.ts";
import { fieldOf, type Placed } from "./place.ts";
import { CODE_SCOPE } from "./spellings.ts";

export type P6Code = { placed: Placed<"ActivityCodeType">; names: CodeNames; placedValues: Placed<"ActivityCode">[] };

export function clashingCodes(codes: Schedule["codes"], inP6: readonly P6Code[]): Diagnostic[] {
  const codeAt = (code: number) => ({ ...codes[code]!, ...inP6[code]! });
  const valueAt = (code: number, value: number) => ({ ...codes[code]!.values[value]!, placed: inP6[code]!.placedValues[value]! });

  const atCode = (kind: ErrorCode, code: number, name: "Name" | "SequenceNumber", wrong: string) =>
    diagnosticOf(kind, problemAt(activityCodeItem(codeAt(code).names), fieldOf(codeAt(code).placed, name), wrong));
  const atValue = (kind: ErrorCode, code: number, value: number, name: "CodeValue" | "SequenceNumber", wrong: string) =>
    diagnosticOf(kind, problemAt(codeValueItem(codeAt(code).names, { value: valueAt(code, value).value, objectId: undefined }), fieldOf(valueAt(code, value).placed, name), wrong));

  const wordsFor = (clash: CodeClash): Diagnostic => {
    switch (clash.kind) {
      case "codes with one name": {
        const [first, later] = [CODE_SCOPE[codeAt(clash.first).scope], CODE_SCOPE[codeAt(clash.code).scope]];
        return atCode("C0514", clash.code, "Name", first === later ? `two ${first} activity codes have this name` : `two activity codes have this name, one ${first} and one ${later}`);
      }
      case "values alike": {
        const [first, later] = [valueAt(clash.code, clash.first).description, valueAt(clash.code, clash.value).description];
        const descriptions = isBlank(first) || isBlank(later) || first === later ? "" : `, ${quoted(first)} and ${quoted(later)}`;
        return atValue("C0515", clash.code, clash.value, "CodeValue", `two values of this activity code are the same${descriptions}`);
      }
      case "value too long":
        return atValue("C0513", clash.code, clash.value, "CodeValue", `it has ${lengthInP6(valueAt(clash.code, clash.value).value)} characters, and this activity code allows ${codeAt(clash.code).maxLength}`);
      case "values with and without a sort order":
        return atValue(
          "C0516",
          clash.code,
          clash.unnumbered,
          "SequenceNumber",
          `it has no sequence number, but value ${quoted(valueAt(clash.code, clash.numbered).value)} has one. Either all values of an activity code have one or none do.`,
        );
      case "codes with and without a sort order":
        return atCode("C0516", clash.unnumbered, "SequenceNumber", `it has no sequence number, but ${activityCodeName(codeAt(clash.numbered).names)} has one. Either all activity codes have one or none do.`);
    }
  };
  return codeClashes(codes).map(wordsFor);
}
