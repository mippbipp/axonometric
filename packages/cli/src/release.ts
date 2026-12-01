import packageJson from "../package.json" with { type: "json" };

export const cliRelease: string = packageJson.version;
