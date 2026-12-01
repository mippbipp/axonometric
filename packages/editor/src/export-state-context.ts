import type { MapState } from "@axonometric/contracts";
import { createContext, use } from "react";

export const ExportStateContext = createContext<MapState | null>(null);

export const useExportState = (): MapState | null => use(ExportStateContext);
