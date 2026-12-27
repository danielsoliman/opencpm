import { readFileSync } from "node:fs";
import { join } from "node:path";

const CLINIC = readFileSync(join(import.meta.dirname, "clinic-from-p6.xml"), "utf8");
const INSIDE_A_NAME_TAG = CLINIC.indexOf("<Name>", CLINIC.indexOf("<Activity>")) + "<Na".length;
const INCOMPLETE = "This P6 XML file is incomplete or damaged. Export it from P6 again.";

export type BadFile = { readonly what: string; readonly text: string; readonly place?: string; readonly message: string };

export const BAD_FILES: readonly BadFile[] = [
  { what: "an unclosed tag", text: "<APIBusinessObjects><Project></APIBusinessObjects>", message: INCOMPLETE },
  { what: "an empty file", text: "", message: INCOMPLETE },
  { what: "an XER file", text: "ERMHDR\t19.12\t2027-03-01\tProject\n%T\tPROJECT\n%F\tproj_id\n%R\t1\n%E\n", message: INCOMPLETE },
  { what: "an export cut off inside a tag", text: CLINIC.slice(0, INSIDE_A_NAME_TAG), message: INCOMPLETE },
  { what: "an export with a stray <!foo> between two activities", text: CLINIC.replace("</Activity>", "</Activity><!foo>"), message: INCOMPLETE },
  {
    what: "a name with a number code for a character XML doesn't allow",
    text: CLINIC.replace("Footings<", "Footings&#1;<"),
    message: "This P6 XML file holds &#1;, a number code for a character XML doesn't allow. Remove it from the file, or export the file from P6 again.",
  },
  { what: "a project with no Id", text: CLINIC.replace("<Id>CLINIC</Id>", ""), place: "Project.Id", message: 'Project "Clinic Addition": it has no Project ID' },
  {
    what: "whole XML that the XML parser refuses",
    text: CLINIC.replace("<APIBusinessObjects>", '<!DOCTYPE APIBusinessObjects [<!ENTITY other SYSTEM "other.xml">]>\n<APIBusinessObjects>'),
    message: "External entities are not supported",
  },
];
