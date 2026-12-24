import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const mergeClasses = extendTailwindMerge({ extend: { theme: { text: ["micro", "table"] } } });

export function cn(...inputs: ClassValue[]) {
  return mergeClasses(clsx(inputs));
}
