const RRULE = new URL("./rrule-commonjs.mjs", import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "rrule") return { url: RRULE, shortCircuit: true };
  return nextResolve(specifier, context);
}
