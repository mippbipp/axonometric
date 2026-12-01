import { createContext, use } from "react";

const none: ReadonlyArray<string> = [];

export const ProposedAddsContext = createContext<ReadonlyArray<string>>(none);

export const useProposedAdds = (): ReadonlyArray<string> =>
  use(ProposedAddsContext);
