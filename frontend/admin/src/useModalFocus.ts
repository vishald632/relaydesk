import { useEffect, type RefObject } from "react";

// Make siblings along the overlay's ancestor path inert, then restore their original state.
export function useModalFocus(ref: RefObject<HTMLElement | null>, enabled: boolean, onEscape: () => void, returnFocus?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = ref.current;
    if (!enabled || !root) return;
    const previous = returnFocus?.current ?? document.activeElement as HTMLElement | null;
    const changed: Array<[HTMLElement, boolean]> = [];
    for (let node: HTMLElement | null = root; node && node !== document.body; node = node.parentElement) {
      for (const sibling of Array.from(node.parentElement?.children ?? [])) {
        if (sibling !== node && sibling instanceof HTMLElement && !sibling.matches("script,style,.menu-scrim,.toast-stack")) {
          changed.push([sibling, sibling.inert]); sibling.inert = true;
        }
      }
    }
    const focusable = () => Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')).filter(el => el.getClientRects().length && !el.closest('[hidden],[inert]'));
    (focusable()[0] ?? root).focus();
    const key = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") {event.preventDefault(); onEscape();}
      if (event.key === "Tab") {
        const items = focusable(), first = items[0], last = items.at(-1);
        if (!first) {event.preventDefault(); root.focus();}
        else if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {event.preventDefault(); last?.focus();}
        else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {event.preventDefault(); first.focus();}
      }
    };
    document.addEventListener("keydown", key);
    return () => {document.removeEventListener("keydown", key); for (const [el, inert] of changed) el.inert = inert; if (previous?.isConnected) previous.focus();};
  }, [ref, enabled, onEscape, returnFocus]);
}
