import type { Placement, Scene, View } from "@axonometric/contracts";
import { createContext } from "react";

export interface EditorView {
  readonly placements: Readonly<Partial<Record<string, Placement>>>;
  readonly revealed: ReadonlySet<string>;
  readonly view: View;
}

export const EditorViewContext = createContext<EditorView | null>(null);

export const EditorSceneContext = createContext<Scene | null>(null);
