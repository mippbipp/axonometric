import { usePageKey } from "./page-key.ts";

export const viewKey = "v";

export const useViewKey = (toggle: () => void) => {
  usePageKey(viewKey, toggle);
};
