import { createContext, use } from "react";

export interface NewGroupForm {
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
}

export const NewGroupContext = createContext<NewGroupForm | null>(null);

export const useNewGroupForm = (): NewGroupForm | null => use(NewGroupContext);
