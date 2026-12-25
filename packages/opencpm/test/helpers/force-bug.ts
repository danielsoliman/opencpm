const { FORCE_BUG_IN, FORCE_BUG_KIND } = process.env;

const BUGS: Record<string, () => never> = {
  mistake: () => {
    throw new TypeError("a forced bug");
  },
  cause: () => {
    throw new Error("the outer error", { cause: new RangeError("the error underneath") });
  },
  text: () => {
    throw "plain text, not an error";
  },
};

const bug = BUGS[FORCE_BUG_KIND ?? "mistake"];
if (FORCE_BUG_IN === undefined || bug === undefined) throw new Error(`FORCE_BUG_IN names the function to break, and FORCE_BUG_KIND is one of ${Object.keys(BUGS).join(", ")}`);

const flatMap = Array.prototype.flatMap;
Array.prototype.flatMap = function (this: unknown[], ...args: Parameters<typeof flatMap>) {
  if (new Error().stack?.includes(`at ${FORCE_BUG_IN} `)) bug();
  return flatMap.apply(this, args);
} as typeof flatMap;
