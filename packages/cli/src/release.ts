import packageJson from "../package.json" with { type: "json" };

/** The axonometric release this CLI is. */
export const cliRelease: string = packageJson.version;
