import { canvasDragging } from "@axonometric/ui/lib/canvas-drag";

export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement);

export const dialogOpen = () =>
  document.querySelector(
    '[role="dialog"][data-open], [role="alertdialog"][data-open]'
  ) !== null;

export const busyReasonOf = (): string | undefined => {
  if (canvasDragging()) {
    return "The engineer is dragging on the map. Try again when they let go.";
  }

  if (dialogOpen()) {
    return "A dialog is open on the engineer's page. Try again when they close it.";
  }

  return isTyping(document.activeElement)
    ? "The engineer is typing in a field. Try again when they're done."
    : undefined;
};
