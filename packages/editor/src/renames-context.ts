import { noRenames } from "@axonometric/contracts";
import type { Renames } from "@axonometric/contracts";
import { createContext, use } from "react";

export const RenamesContext = createContext<Renames>(noRenames);

export const useRenames = (): Renames => use(RenamesContext);
