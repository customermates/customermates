# Overlay contract

Customermates composes its overlays from the shadcn-based primitives in this directory (style `new-york` in `components.json`). The wrappers add the repository's mobile viewport, safe-area, collision, scrolling, dismissal, and focus-return contract. Mechanically decidable rules are enforced by [the convention suite](../../tests/conventions/overlay-contract.test.ts); runtime behavior is exercised in the [overlay gallery](<../../app/[locale]/(protected)/w/[workspace]/test/overlays/page.tsx>).

## Decision matrix

Choose an overlay by what the interaction is, not by how much room is left.

| Use               | When                                                                         | Width                                      | Max height               | Scroll owner                              | Small screens                                    |
| ----------------- | ---------------------------------------------------------------------------- | ------------------------------------------ | ------------------------ | ----------------------------------------- | ------------------------------------------------ |
| **Tooltip**       | Supplementary hint only; never the sole carrier of a label, state, or action | `w-fit`, capped at available width         | content                  | none                                      | unchanged                                        |
| **Dropdown menu** | Short contextual action list                                                 | `min-w-32`, capped at available width      | available height         | the content                               | unchanged                                        |
| **Select**        | Bounded value choice                                                         | trigger width                              | available height         | the content                               | unchanged                                        |
| **Popover**       | Lightweight anchored content                                                 | `w-72` default, capped at available width  | available height         | exactly one region                        | promote with `ResponsiveOverlay` when form-heavy |
| **AppModal**      | Focused blocking task or form                                                | `sm:max-w-{sm,md,lg,xl,3xl,5xl}`           | `--overlay-block-budget` | `AppCardBody`                             | Dialog at `md`+, Drawer below                    |
| **AlertDialog**   | Destructive or consequential confirmation, only through `ConfirmDialog`      | `max-w-xs` / `sm:max-w-lg`                 | `--overlay-block-budget` | `AppCardBody` in `ConfirmDialog`          | stays a centered dialog                          |
| **Sheet**         | Side surface tied to the current page                                        | `w-3/4 sm:max-w-sm`, widened per call site | viewport                 | `SheetBody`, or a delegated `AppCardBody` | unchanged                                        |
| **Drawer**        | Mobile presentation of a modal                                               | full width                                 | `--sheet-block-budget`   | `DrawerBody`                              | this is the small-screen form                    |
| **CommandDialog** | Search or command workflow                                                   | `sm:max-w-lg`                              | `--overlay-block-budget` | `CommandList`                             | unchanged                                        |

## Required composition

- Give each overlay exactly one vertical scroll owner, with `min-h-0` on every ancestor between that owner and the positioned root.
- Align every visible overlay header left across Dialog, Drawer, Sheet, Popover, AlertDialog, and AppModal presentations. Non-overlay card compositions may opt into another alignment explicitly.
- Keep AppModal headers limited to titles and non-interactive metadata. Pass header actions as typed descriptors through the AppModal `actions` slot. AppModal alone renders them in a fixed top-right rail beside Close (`OVERLAY_ACTION_RAIL_CLASS`), ordered Ask AI, Customize, other, Delete, then navigation. Each icon action is a 32×32 (`icon-sm`) ghost control with a 16px icon, semantic color, accessible name, tooltip, and disabled/busy behavior; an Ask AI action (`kind: "assistant"`) is the same icon control, with its label only in the tooltip. Every action takes one slot. AppModal publishes the slot count as `data-overlay-action-count`, and `AppCardHeader` (`p-6 pb-0`) widens its right padding to clear the rail: `pr-14` for Close alone, then `pr-24`, `pr-36`, `pr-46`, `pr-57`, `pr-68`, and `pr-79` for one to six slots. The sheet presentation with a visible title (`SheetHeader` in `components/modal/app-modal.tsx`) has the same ladder only up to four slots. Keep a header at six slots or fewer; callers cannot override those visual dimensions. A data view inside an overlay may pass its compact Filters and Appearance triggers through the AppModal `controls` slot (`{ node, slots }`); they render at the start of the same rail as the same 32×32 ghost controls, count toward the slot total, and show their dot only for the user's own changes.
- The title of a dialog says what happens: "New webhook", never just "Webhook". A dialog that edits shows the name of the thing, with its kind in the line below. Both come from [`AppModalHeading`](../modal/app-modal-heading.tsx), and the dialog passes `titleInContent`, so the title is read out once.
- Keep task-overlay headers and action footers divider-free. Use separators inside structured content only; retain each primitive's outer surface or edge border.
- Keep ordinary anchored overlays at `z-50`. Persistent assistant panels use `OVERLAY_RAISED_PANEL_LAYER_CLASS`, and overlays or guidance launched from those panels use `OVERLAY_TOPMOST_LAYER_CLASS`, so page filters cannot cover the assistant without hiding its own controls.
- In a wide window the assistant panel stands beside the page. Sheets, dialogs, confirmations and notifications then keep out of `--assistant-clearance`, and anchored overlays take the same strip as collision padding (`useOverlayCollisionPadding`). What the panel itself opens is inside `InsideAssistantContext` and has the whole window.
- Page overlays stay modal and mounted beside the assistant. Opening or closing the assistant panel, or a spotlight or tour starting or ending, never changes the modality of an open dialog, drawer (including the vaul drawer on small screens), popover, or record sheet and never remounts it, so its tab, typed text, and focus survive.
- Spread `assistantSurfaceProps` from [`assistant-surface.ts`](../modal/assistant-surface.ts) on every interactive assistant surface: the panel, its tour card, and any non-modal overlay the panel opens. The surface opts itself out of the page modal instead: it takes pointer events through the body lock, carries `aria-live` so the modal's `aria-hidden` spares it, and stops its own focus, wheel, and touch events after React has handled them, so the modal's focus trap and scroll lock never see them.
- AppModal, the record drawer, and ResponsiveOverlay pass `keepOpenForAssistantSurface` as `onInteractOutside` and `onEscapeKeyDown`, and their modal presentations pass `releaseFocusToAssistantSurface` as `onBlur`. A press, focus, or Escape inside `[data-agent-surface]` therefore never closes them; a press anywhere else still does.
- Escape closes only the top layer. Pressed inside an assistant surface, it belongs to the assistant, which takes it with `claimEscapeForAssistant`: it ends a running tour, or closes the panel while no spotlight is showing, and the page overlay beneath stays open. Pressed anywhere else, only the most recently opened layer closes, and the panel closes only when no other layer is open.
- An AppModal launched from the assistant passes `layerClassName={OVERLAY_TOPMOST_LAYER_CLASS}`, covers the panel, and keeps its focus trap.
- Popovers, drawers, and ResponsiveOverlay move focus into themselves when they open, as the desktop dialog does, and Escape gives it back to the control that opened them. `PopoverContent` does this on its own, so give it an `aria-label` or a visible title through `aria-labelledby`. A popover that starts with a search passes `onOpenAutoFocus={focusOverlaySearch}`: the search is ready to type in, and on a phone the on-screen keyboard stays closed. Do not rely on `autoFocus` inside a popover: the focus trap of a surrounding dialog takes it back.
- Only a popover that opens under the pointer or is mounted while the page loads leaves the focus where it is, and says so with its own `onOpenAutoFocus`, as `usage-ring.tsx` and `public-navbar-menu.tsx` do.
- An overlay without a description renders no `aria-describedby`.
- An overlay that animates by its state carries `motion-reduce:animate-none!`, so it appears and goes at once for people who have switched movement off. The `!` is needed: the rule for the open state is the stronger one.
- A programmatically focused container never draws the browser's default focus outline. Overlay contents carry `outline-none`, and the base layer of `styles/globals.css` clears the outline on `[tabindex="-1"]`, overlay surfaces, Radix popper content, and `main`. Interactive controls keep one of the two marks of `focus-line.ts`.
- CommandDialog renders Close inside the `CommandInput` row, vertically centred, with its glyph inset from the right edge by the same distance as the search icon from the left.
- A dropdown menu opens with the tap, not when a finger or pen lands on its trigger, so a swipe that starts there scrolls the page. The mouse opens it on press. Compose `DropdownMenuTrigger`; do not open a menu from `onPointerDown`.
- A menu item that opens another overlay or hands off to Mate defers that step to the menu's close with `useAfterOverlayClose`: `defer(run)` in `onSelect`, and the hook's `onCloseAutoFocus` on the menu content runs it once and keeps focus from returning to the trigger (pass `{ keepFocus: false }` to let it return).
- Controlled overlays without a primitive trigger use `useOverlayFocusReturn`. Custom navigation lifecycles reuse `overlay-focus-target` rather than duplicating element, stable-ID, visibility, or remount logic.
- Always provide a stable focus fallback when an opener can unmount. Never return focus into an inert or closing overlay.
- The content of every modal surface attaches `letFocusMoveOn` from [`overlay-focus-move.ts`](overlay-focus-move.ts). A browser leaves one field before it arrives in the next, and the focus trap takes the focus onto the surface when something inside disappears in between, such as a long text that folds up. Without `letFocusMoveOn` that click or Tab is lost, and with it whatever is typed next. For a place inside it, a surface that holds the focus itself counts as a lost focus (`focusLost` in [`late-focus.ts`](late-focus.ts)), like the page outside an overlay.
- Import raw `radix-ui` overlay roots and `cmdk` only inside `components/ui/*`; all other code composes these wrappers.

Preferred patterns:

- Derive block size from `--overlay-block-budget` or `--sheet-block-budget` in [`styles/globals.css`](../../styles/globals.css).
- Read safe areas through `var(--safe-top|right|bottom|left)` and add them to existing padding, for example `calc(1rem + var(--safe-left))`.
- Anchor floating content with Popover or Floating UI. Use `PopoverAnchor` with a virtual reference when no DOM trigger exists, as in [`editor-floating-menu.tsx`](../editor/editor-floating-menu.tsx).
- Cap anchored content with the matching Radix available-width and available-height variables.
- When a Sheet hosts an AppCard, constrain `SheetBody` as a non-scrolling flex column and delegate scrolling to `AppCardBody`; do not leave both regions scrollable.

Prohibited patterns:

- Block-axis `vh`, `h-screen`, or new hard-coded viewport arithmetic.
- Raw `env(safe-area-inset-*)` outside the shared tokens.
- Hand-positioned `fixed` or `absolute` floating surfaces with a `z-` class.
- A second `max-h` scroller nested inside a modal.
- `border-t` or `border-b` dividers on task-overlay headers and action footers.

## Reviewed limits

Nested dropdown submenus cannot always fit beside their parent on a small screen. The shared cap handles negative available-width reports, but prefer a flat menu or the responsive Dialog/Drawer path for phone-critical actions. The production call sites of `DropdownMenuSubContent` are the sidebar menus in `app/components/navigation/nav-sections.tsx` and `nav-user.tsx`.

`SelectContent` deliberately defaults to `position="popper"` rather than shadcn's `item-aligned`. Item-aligned does not provide inline-axis collision avoidance or `--radix-select-content-available-width`; Popper keeps the surface inside the viewport gutter. The shared width cap still protects a call site that opts back into item-aligned.

The `/test/overlays` gallery covers long and overflowing content, German copy, long identifiers, nested states, validation, and many-action layouts. Cases are deep-linkable with `?case=&content=&actions=&anchor=&state=&safe=`; `open=0` starts a case closed, and `matrixRun` and `matrixCell` label a run of the matrix. The repository has no automated runner for the gallery; it is opened by hand.
