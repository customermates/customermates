import { FOCUS_EDGE_CLASS, FOCUS_LINE_CLASS } from "./focus-line";
import { HIT_AREA_CLASS } from "./hit-area";

export const iconButtonClass = `${HIT_AREA_CLASS} inline-flex shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none transition-[color,transform] hover:text-foreground disabled:pointer-events-none disabled:opacity-50 active:scale-[0.97] motion-reduce:transition-none ${FOCUS_LINE_CLASS}`;

export const iconButtonIconClass = "size-3 shrink-0";
export const fieldActionButtonClass = `size-5 rounded-md hover:bg-accent hover:text-accent-foreground ${FOCUS_EDGE_CLASS}`;
export const fieldActionIconClass = "size-3.5";
