import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import {
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Path,
  Scope,
} from "effect";
import { CliError } from "effect/cli";

import { withLock } from "../src/lock.ts";
import { PutBackFailed, writeAll } from "../src/write-files.ts";
import type { Output } from "../src/write-files.ts";
import { homeAt, makeHome } from "./harness.ts";

const writeLocked = (outputs: ReadonlyArray<Output>) =>
  makeHome({}).pipe(
    Effect.flatMap((lockHome) => withLock(homeAt(lockHome), "test")),
    Effect.flatMap((lock) => writeAll(lock, outputs))
  );

describe("writing outputs", () => {
  it.live.skipIf(process.platform !== "win32")(
    "waits for a target held open elsewhere",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* makeHome({});
        const file = path.join(home, "held.json");

        yield* fs.writeFileString(file, "old");

        const holder = yield* Scope.make();

        yield* fs.open(file, { flag: "r" }).pipe(Scope.provide(holder));

        yield* Effect.sleep(Duration.millis(50)).pipe(
          Effect.andThen(Scope.close(holder, Exit.void)),
          Effect.forkScoped
        );

        yield* writeLocked([{ content: "new", file }]);

        const fileText = yield* fs.readFileString(file);
        assert.strictEqual(fileText, "new");
        const tmpExists = yield* fs.exists(`${file}.${process.pid}.tmp`);
        assert.isFalse(tmpExists);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    10_000
  );

  it.live(
    "puts back the files already renamed when a later rename fails, and removes temporaries",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* makeHome({ "one.json": "old one" });
        const one = path.join(home, "one.json");
        const two = path.join(home, "two.json");
        const three = path.join(home, "three.json");

        const refused = yield* fs
          .rename(path.join(home, "missing"), path.join(home, "nowhere", "x"))
          .pipe(Effect.flip);

        const failing: FileSystem.FileSystem = {
          ...fs,
          rename: (from, to) =>
            to === three ? Effect.fail(refused) : fs.rename(from, to),
        };

        const exit = yield* writeLocked([
          { content: "new one", file: one },
          { content: "new two", file: two },
          { content: "new three", file: three },
        ]).pipe(
          Effect.provideService(FileSystem.FileSystem, failing),
          Effect.exit
        );

        assert.isTrue(Exit.isFailure(exit));
        const oneText = yield* fs.readFileString(one);
        assert.strictEqual(oneText, "old one");
        const twoExists = yield* fs.exists(two);
        assert.isFalse(twoExists);
        const threeExists = yield* fs.exists(three);
        assert.isFalse(threeExists);
        const entries = yield* fs.readDirectory(home);
        assert.sameMembers(entries, ["one.json"]);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it.live("fails with the rename's own error when every file is put back", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* makeHome({ "one.json": "old one" });
      const one = path.join(home, "one.json");
      const two = path.join(home, "two.json");

      const refused = yield* fs
        .rename(path.join(home, "missing"), path.join(home, "nowhere", "x"))
        .pipe(Effect.flip);

      const failing: FileSystem.FileSystem = {
        ...fs,
        rename: (from, to) =>
          to === two ? Effect.fail(refused) : fs.rename(from, to),
      };

      const failure = yield* writeLocked([
        { content: "new one", file: one },
        { content: "new two", file: two },
      ]).pipe(
        Effect.provideService(FileSystem.FileSystem, failing),
        Effect.flip
      );

      assert.strictEqual(failure, refused);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it.live(
    "names the files it couldn't put back, and still puts back the rest",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* makeHome({ "one.json": "old one" });
        const one = path.join(home, "one.json");
        const two = path.join(home, "two.json");
        const three = path.join(home, "three.json");

        const refused = yield* fs
          .rename(path.join(home, "missing"), path.join(home, "nowhere", "x"))
          .pipe(Effect.flip);

        const failing: FileSystem.FileSystem = {
          ...fs,
          remove: (file, options) =>
            file === two ? Effect.fail(refused) : fs.remove(file, options),
          rename: (from, to) =>
            to === three ? Effect.fail(refused) : fs.rename(from, to),
        };

        const failure = yield* writeLocked([
          { content: "new one", file: one },
          { content: "new two", file: two },
          { content: "new three", file: three },
        ]).pipe(
          Effect.provideService(FileSystem.FileSystem, failing),
          Effect.flip
        );

        assert.instanceOf(failure, PutBackFailed);
        assert.deepStrictEqual(failure.files, [two]);
        assert.include(failure[CliError.userMessage], two);
        assert.strictEqual(failure.cause, refused);
        const oneText = yield* fs.readFileString(one);
        assert.strictEqual(oneText, "old one");
        const twoText = yield* fs.readFileString(two);
        assert.strictEqual(twoText, "new two");
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it.live(
    "puts back the files already renamed when it is interrupted mid-write",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* makeHome({ "one.json": "old one" });
        const one = path.join(home, "one.json");
        const two = path.join(home, "two.json");
        const reached = yield* Deferred.make<boolean>();

        const hanging: FileSystem.FileSystem = {
          ...fs,
          rename: (from, to) =>
            to === two
              ? Deferred.succeed(reached, true).pipe(
                  Effect.andThen(Effect.never)
                )
              : fs.rename(from, to),
        };

        const fiber = yield* writeLocked([
          { content: "new one", file: one },
          { content: "new two", file: two },
        ]).pipe(
          Effect.provideService(FileSystem.FileSystem, hanging),
          Effect.forkChild
        );

        yield* Deferred.await(reached);
        yield* Fiber.interrupt(fiber);

        const oneText = yield* fs.readFileString(one);
        assert.strictEqual(oneText, "old one");
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it.live(
    "finishes putting the files back when it is interrupted during the put-back",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* makeHome({ "one.json": "old one" });
        const one = path.join(home, "one.json");
        const two = path.join(home, "two.json");
        const reached = yield* Deferred.make<boolean>();
        const release = yield* Deferred.make<boolean>();
        let renamesIntoOne = 0;

        const refused = yield* fs
          .rename(path.join(home, "missing"), path.join(home, "nowhere", "x"))
          .pipe(Effect.flip);

        const stalling: FileSystem.FileSystem = {
          ...fs,
          rename: (from, to) => {
            if (to === two) {
              return Effect.fail(refused);
            }

            if (to === one) {
              renamesIntoOne += 1;
            }

            return to === one && renamesIntoOne === 2
              ? Deferred.succeed(reached, true).pipe(
                  Effect.andThen(Deferred.await(release)),
                  Effect.andThen(Effect.yieldNow),
                  Effect.andThen(fs.rename(from, to))
                )
              : fs.rename(from, to);
          },
        };

        const fiber = yield* writeLocked([
          { content: "new one", file: one },
          { content: "new two", file: two },
        ]).pipe(
          Effect.provideService(FileSystem.FileSystem, stalling),
          Effect.forkChild
        );

        yield* Deferred.await(reached);
        const interrupting = yield* Fiber.interrupt(fiber).pipe(
          Effect.forkChild
        );
        yield* Deferred.succeed(release, true);
        yield* Fiber.join(interrupting);

        const oneText = yield* fs.readFileString(one);
        assert.strictEqual(oneText, "old one");
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it.live("puts back the files already renamed when a rename dies", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* makeHome({ "one.json": "old one" });
      const one = path.join(home, "one.json");
      const two = path.join(home, "two.json");

      const dying: FileSystem.FileSystem = {
        ...fs,
        rename: (from, to) =>
          to === two ? Effect.die("rename broke") : fs.rename(from, to),
      };

      const exit = yield* writeLocked([
        { content: "new one", file: one },
        { content: "new two", file: two },
      ]).pipe(Effect.provideService(FileSystem.FileSystem, dying), Effect.exit);

      assert.isTrue(Exit.isFailure(exit));
      const oneText = yield* fs.readFileString(one);
      assert.strictEqual(oneText, "old one");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it.live(
    "puts back a file whose rename replaced it but still reported a failure",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* makeHome({ "one.json": "old one" });
        const one = path.join(home, "one.json");

        const refused = yield* fs
          .rename(path.join(home, "missing"), path.join(home, "nowhere", "x"))
          .pipe(Effect.flip);

        let renamesIntoOne = 0;

        const replacingThenFailing: FileSystem.FileSystem = {
          ...fs,
          rename: (from, to) => {
            if (to === one) {
              renamesIntoOne += 1;
            }

            return to === one && renamesIntoOne === 1
              ? fs.rename(from, to).pipe(Effect.andThen(Effect.fail(refused)))
              : fs.rename(from, to);
          },
        };

        const failure = yield* writeLocked([
          { content: "new one", file: one },
        ]).pipe(
          Effect.provideService(FileSystem.FileSystem, replacingThenFailing),
          Effect.flip
        );

        assert.strictEqual(failure, refused);
        const oneText = yield* fs.readFileString(one);
        assert.strictEqual(oneText, "old one");
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it.live(
    "puts back a file its rename created when interrupted before the rename returns",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* makeHome({ "one.json": "old one" });
        const one = path.join(home, "one.json");
        const two = path.join(home, "two.json");
        const reached = yield* Deferred.make<boolean>();

        const renamingThenHanging: FileSystem.FileSystem = {
          ...fs,
          rename: (from, to) =>
            to === two
              ? fs
                  .rename(from, to)
                  .pipe(
                    Effect.andThen(Deferred.succeed(reached, true)),
                    Effect.andThen(Effect.never)
                  )
              : fs.rename(from, to),
        };

        const fiber = yield* writeLocked([
          { content: "new one", file: one },
          { content: "new two", file: two },
        ]).pipe(
          Effect.provideService(FileSystem.FileSystem, renamingThenHanging),
          Effect.forkChild
        );

        yield* Deferred.await(reached);
        yield* Fiber.interrupt(fiber);

        const oneText = yield* fs.readFileString(one);
        assert.strictEqual(oneText, "old one");
        const twoExists = yield* fs.exists(two);
        assert.isFalse(twoExists);
        const entries = yield* fs.readDirectory(home);
        assert.sameMembers(entries, ["one.json"]);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it.live("puts back a binary file byte for byte", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* makeHome({});
      const image = path.join(home, "map.png");
      const two = path.join(home, "two.json");
      const old = new Uint8Array([137, 80, 255, 0, 195]);

      yield* fs.writeFile(image, old);

      const refused = yield* fs
        .rename(path.join(home, "missing"), path.join(home, "nowhere", "x"))
        .pipe(Effect.flip);

      const failing: FileSystem.FileSystem = {
        ...fs,
        rename: (from, to) =>
          to === two ? Effect.fail(refused) : fs.rename(from, to),
      };

      const exit = yield* writeLocked([
        { content: new Uint8Array([1, 2, 3]), file: image },
        { content: "new two", file: two },
      ]).pipe(
        Effect.provideService(FileSystem.FileSystem, failing),
        Effect.exit
      );

      assert.isTrue(Exit.isFailure(exit));
      const restored = yield* fs.readFile(image);
      assert.deepStrictEqual([...restored], [...old]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it.live("refuses an exclusive output that exists, and changes nothing", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* makeHome({ "a.json": "old a", "b.json": "old b" });
      const a = path.join(home, "a.json");
      const b = path.join(home, "b.json");

      const exit = yield* writeLocked([
        { content: "new a", file: a },
        { content: "new b", exclusive: true, file: b },
      ]).pipe(Effect.exit);

      assert.isTrue(Exit.isFailure(exit));
      const aText = yield* fs.readFileString(a);
      assert.strictEqual(aText, "old a");
      const bText = yield* fs.readFileString(b);
      assert.strictEqual(bText, "old b");
      const entries = yield* fs.readDirectory(home);
      assert.sameMembers(entries, ["a.json", "b.json"]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );
});
