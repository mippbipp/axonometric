import { expectTypeOf } from "vitest";

import type { BatchItem } from "../src/index.ts";
import type { itemFields } from "../src/proposals.ts";

expectTypeOf<keyof typeof itemFields>().toEqualTypeOf<BatchItem["kind"]>();
