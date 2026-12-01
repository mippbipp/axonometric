import { editStorage } from "@axonometric/contracts";
import { Option } from "effect";
import { useSyncExternalStore } from "react";

const remembered = { on: false };

const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/** `localStorage` can throw: a browser may block it for the page. */
const read = (): boolean => {
  try {
    return localStorage.getItem(editStorage.key) === editStorage.on;
  } catch {
    return remembered.on;
  }
};

const write = (on: boolean) => {
  remembered.on = on;

  Option.liftThrowable(() => {
    if (on) {
      localStorage.setItem(editStorage.key, editStorage.on);
    } else {
      localStorage.removeItem(editStorage.key);
    }
  })();

  for (const listener of listeners) {
    listener();
  }
};

export const useStoredEdit = () =>
  [useSyncExternalStore(subscribe, read), write] as const;
