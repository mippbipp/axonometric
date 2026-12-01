import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Array as Arr, Effect, FileSystem, Path, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

class BuildFailed extends Schema.TaggedError<
  BuildFailed,
  { readonly brand: unique symbol }
>()("BuildFailed", { message: Schema.String }) {}

const osNames: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "darwin",
  linux: "linux",
  win32: "windows",
};

const run = Effect.fnUntraced(function* (
  command: string,
  args: ReadonlyArray<string>
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const exitCode = yield* spawner.exitCode(
    ChildProcess.make(command, args, { stderr: "inherit", stdout: "inherit" })
  );

  if (exitCode !== ChildProcessSpawner.ExitCode(0)) {
    return yield* BuildFailed.make({
      message: `${command} ${Arr.join(args, " ")} exited with code ${exitCode}.`,
    });
  }

  return exitCode;
});

const buildBinary = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const os = osNames[process.platform];

  if (os === undefined) {
    return yield* BuildFailed.make({
      message: `There's no binary target for ${process.platform}.`,
    });
  }

  const packageDir = path.join(import.meta.dirname, "..");
  const releaseDir = path.join(packageDir, "release");
  const target = `axonometric-${os}-${process.arch}`;
  const targetDir = path.join(releaseDir, target);
  const binaryName = os === "windows" ? "axonometric.exe" : "axonometric";
  const binary = path.join(targetDir, binaryName);

  const archive = path.join(
    releaseDir,
    `${target}${os === "windows" ? ".zip" : ".tar.gz"}`
  );

  yield* fs.remove(targetDir, { force: true, recursive: true });
  yield* fs.remove(archive, { force: true });
  yield* fs.makeDirectory(targetDir, { recursive: true });

  yield* run("bun", [
    "build",
    "--compile",
    "--no-compile-autoload-dotenv",
    "--no-compile-autoload-bunfig",
    path.join(packageDir, "dist", "bin.mjs"),
    "--outfile",
    binary,
  ]);

  yield* os === "windows"
    ? run("powershell", [
        "-NoProfile",
        "-Command",
        `Compress-Archive -Path '${binary}' -DestinationPath '${archive}'`,
      ])
    : run("tar", ["-czf", archive, "-C", targetDir, binaryName]);

  yield* Effect.log(`Built ${binary} and ${archive}.`);

  return binary;
});

NodeRuntime.runMain(buildBinary.pipe(Effect.provide(NodeServices.layer)));
