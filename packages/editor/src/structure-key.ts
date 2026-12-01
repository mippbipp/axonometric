import { Array as Arr, Result } from "effect";

const keyPrefix = "structure:";

export const structureKey = (id: string) => `${keyPrefix}${id}`;

export const structureIdsOf = (keys: ReadonlyArray<string>) =>
  Arr.filterMap(keys, (key) =>
    key.startsWith(keyPrefix)
      ? Result.succeed(key.slice(keyPrefix.length))
      : Result.failVoid
  );
