import packageJson from "../package.json" with { type: "json" };

/** The axonometric version this CLI is. */
export const cliVersion: string = packageJson.version;
