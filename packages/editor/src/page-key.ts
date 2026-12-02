import { useShortcut } from "@axonometric/ui/lib/shortcuts";

/**
 * Registers `key` both with and without Shift. ui-sdk already lets a symbol
 * like `]` run with Shift, but matches Shift exactly on a letter like `v` or a
 * named key like `arrowright`.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a React hook, called as `usePageKey(key, run)`, never piped.
export const usePageKey = (
  key: string,
  run: () => void,
  options: {
    readonly allowInInput?: boolean;
    readonly layer?: () => Element | null;
    readonly when?: () => boolean;
  } = {}
) => {
  useShortcut(key, run, { ...options, repeat: true });
  useShortcut(`shift+${key}`, run, { ...options, repeat: true });
};
