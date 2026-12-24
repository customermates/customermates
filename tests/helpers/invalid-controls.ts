/** What a screen reader reads out as the reason at each control that is marked as wrong. */
export function reasonsOfInvalidControls(container: ParentNode): string[] {
  return [...container.querySelectorAll('[aria-invalid="true"]')].map((control) =>
    (control.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => (id && document.getElementById(id)?.textContent) || "")
      .join(" "),
  );
}
