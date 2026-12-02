import { expectTypeOf } from "vitest";

import type { MapLock } from "../src/lock.ts";
import type { loadForWrite } from "../src/pending-writes.ts";
import type { writeAll } from "../src/write-files.ts";

expectTypeOf<object>().not.toExtend<MapLock>();
expectTypeOf<Readonly<Record<symbol, true>>>().not.toExtend<MapLock>();
expectTypeOf<Parameters<typeof writeAll>[0]>().toEqualTypeOf<MapLock>();
expectTypeOf<Parameters<typeof loadForWrite>[0]>().toEqualTypeOf<MapLock>();
