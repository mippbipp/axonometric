import { createContext, use } from "react";

export interface EditSwitch {
  readonly on: boolean;
  readonly set: (on: boolean) => void;
}

export const EditContext = createContext<EditSwitch | null>(null);

export const useEditSwitch = (): EditSwitch | null => use(EditContext);

export const useEditOn = (): boolean => useEditSwitch()?.on === true;

export const useWhileEditOn = <A>(value: A | null): A | null =>
  useEditOn() ? value : null;
