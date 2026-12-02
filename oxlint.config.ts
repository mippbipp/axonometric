import { recommended } from "@effect/tsgo/oxlint-presets";
import nkzw from "@nkzw/oxlint-config/with-sorting";
import { defineConfig } from "oxlint";

const MANUAL_EFFECT_RUNNER_MESSAGE =
  "Write the test with `it.effect(...)` or `layer(...)(...)` from `@effect/vitest`.";

export default defineConfig({
  categories: {
    correctness: "error",
    nursery: "off",
    pedantic: "warn",
    perf: "error",
    restriction: "warn",
    style: "warn",
    suspicious: "warn",
  },
  env: {
    builtin: true,
  },
  extends: [recommended, nkzw],
  globals: {},
  ignorePatterns: [
    "dist/**",
    ".agent/**",
    ".agents/**",
    ".claude/**",
    ".codex/**",
    ".continue/**",
    ".cursor/**",
    ".gemini/**",
    ".opencode/**",
    ".pi/**",
    ".roo/**",
    ".windsurf/**",
    "**/test/fixtures/**",
  ],
  jsPlugins: [
    "eslint-plugin-turbo",
    "@shadcn/lint",
    "./lint/spotlight-sets.ts",
  ],
  options: {
    denyWarnings: true,
    typeAware: true,
    typeCheck: true,
  },
  overrides: [
    {
      excludeFiles: ["packages/drawing/src/fading.ts"],
      files: ["packages/drawing/src/**"],
      rules: { "axonometric/spotlight-sets": "error" },
    },
    {
      files: ["*.config.ts"],
      rules: {
        "effecttsgo/prefer-effect-array": "off",
      },
    },
    {
      files: ["packages/cli/src/bin.ts", "packages/cli/scripts/*.ts"],
      rules: {
        "effecttsgo/strict-effect-provide": "off",
        "vitest/require-hook": "off",
      },
    },
    {
      files: ["packages/cli/tsdown.config.ts"],
      rules: {
        "effecttsgo/global-json": "off",
      },
    },
    {
      files: ["perf/*.bench.ts"],
      rules: {
        "effecttsgo/async-function": "off",
        "effecttsgo/global-date": "off",
        "effecttsgo/global-json": "off",
        "effecttsgo/node-builtin-import": "off",
        "node/no-sync": "off",
        "unicorn/import-style": "off",
        "vitest/require-hook": "off",
      },
    },
    {
      files: ["packages/editor/**/*.ts", "packages/editor/**/*.tsx"],
      rules: {
        "@nkzw/no-instanceof": "off",
        "effecttsgo/prefer-effect-array": "off",
        "effecttsgo/prefer-effect-record": "off",
        "effecttsgo/prefer-effect-string": "off",
      },
    },
    {
      files: [
        "packages/ui/src/components/canvas-items.tsx",
        "packages/ui/src/components/connect-ports.tsx",
        "packages/ui/src/components/ground-drag.tsx",
        "packages/ui/src/components/ground-gesture.tsx",
        "packages/ui/src/components/pannable-canvas.tsx",
        "packages/ui/test/connect-ports.test.tsx",
        "packages/ui/test/ground-gesture.test.tsx",
        "packages/ui/test/pannable-canvas.test.tsx",
      ],
      rules: {
        "@nkzw/no-instanceof": "off",
      },
    },
    {
      files: ["packages/editor/src/ready-for-review.tsx"],
      rules: {
        "promise/always-return": "off",
        "promise/catch-or-return": "off",
        "promise/no-callback-in-promise": "off",
        "promise/prefer-catch": "off",
      },
    },
    {
      files: ["packages/editor/src/main.tsx"],
      rules: {
        "import/no-unassigned-import": "off",
      },
    },
    {
      files: ["packages/editor/src/*.worker.ts"],
      rules: {
        "vitest/require-hook": "off",
      },
    },
    {
      files: ["**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
      rules: {
        "eslint/no-restricted-properties": [
          "error",
          ...[
            "runCallback",
            "runCallbackWith",
            "runFork",
            "runForkWith",
            "runPromise",
            "runPromiseExit",
            "runPromiseExitWith",
            "runPromiseWith",
            "runSync",
            "runSyncExit",
            "runSyncExitWith",
            "runSyncWith",
          ].map((property) => ({
            message: MANUAL_EFFECT_RUNNER_MESSAGE,
            object: "Effect",
            property,
          })),
          {
            message: MANUAL_EFFECT_RUNNER_MESSAGE,
            object: "ManagedRuntime",
            property: "make",
          },
        ],
      },
    },
    {
      files: ["**/*.test.ts", "**/test/**/*.ts"],
      rules: {
        "effecttsgo/global-json": "off",
        "effecttsgo/missing-pipeable-signature": "off",
        "effecttsgo/strict-effect-provide": "off",
        "vitest/no-importing-vitest-globals": "off",
        "vitest/prefer-expect-assertions": "off",
        "vitest/require-hook": "off",
      },
    },
    {
      files: ["packages/contracts/test/**/*.ts"],
      rules: {
        "vitest/require-test-timeout": "off",
      },
    },
    {
      files: ["packages/cli/test/view-tools.test.ts"],
      rules: {
        "vitest/require-test-timeout": "off",
      },
    },
    {
      files: ["packages/ui/test/**/*.ts", "packages/ui/test/**/*.tsx"],
      rules: {
        "effecttsgo/async-function": "off",
        "effecttsgo/global-timers": "off",
        "effecttsgo/new-promise": "off",
        "effecttsgo/prefer-effect-array": "off",
        "promise/avoid-new": "off",
        "vitest/no-importing-vitest-globals": "off",
        "vitest/require-test-timeout": "off",
        // ui-sdk reads this global to turn development warnings into errors
        "eslint/no-underscore-dangle": [
          "error",
          { allow: ["_id", "__UI_SDK_STRICT__"] },
        ],
      },
    },
    {
      files: ["**/*.tsx"],
      rules: {
        "eslint/func-style": "off",
        "react/jsx-props-no-spreading": "off",
      },
    },
    {
      files: [
        "packages/ui/src/components/*.tsx",
        "packages/ui/src/lib/*-variants.ts",
      ],
      rules: {
        "effecttsgo/strict-boolean-expressions": "off",
        "react/only-export-components": "off",
        "shadcn/no-arbitrary-values": "off",
        "shadcn/no-restyle": "off",
        "shadcn/require-static-classes": "off",
      },
    },
  ],
  plugins: [
    "unicorn",
    "typescript",
    "oxc",
    "eslint",
    "vitest",
    "jsx-a11y",
    "react",
    "node",
    "import",
  ],
  rules: {
    "effecttsgo/api-stability-leak": "off",
    "eslint/capitalized-comments": "off",
    "eslint/class-methods-use-this": "off",
    "eslint/func-names": "off",
    "eslint/func-style": "off",
    "eslint/id-length": "off",
    "eslint/init-declarations": "off",
    "eslint/max-classes-per-file": "off",
    "eslint/max-lines": "off",
    "eslint/max-lines-per-function": "off",
    "eslint/max-statements": "off",

    "eslint/new-cap": "off",

    "eslint/no-await-in-loop": "off",
    "eslint/no-bitwise": "off",
    "eslint/no-duplicate-imports": [
      "error",
      {
        allowSeparateTypeImports: true,
      },
    ],
    "eslint/no-empty-function": "off",
    "eslint/no-inline-comments": "off",
    "eslint/no-magic-numbers": "off",

    "eslint/no-nested-ternary": "off",

    "eslint/no-plusplus": "off",
    "eslint/no-promise-executor-return": "off",
    "eslint/no-ternary": "off",
    "eslint/no-undef": "off",
    "eslint/no-undefined": "off",
    "eslint/no-underscore-dangle": "error",
    "eslint/no-use-before-define": "off",
    "eslint/no-void": "off",
    "eslint/no-warning-comments": ["warn", { terms: ["fixme", "xxx"] }],
    "eslint/one-var": ["error", "never"],
    "eslint/sort-imports": "off",
    "eslint/sort-keys": "off",
    "import/consistent-type-specifier-style": "off",
    "import/default": "off",
    "import/exports-last": "off",
    "import/group-exports": "off",
    "import/max-dependencies": "off",
    "import/named": "off",
    "import/namespace": "off",
    "import/no-default-export": "off",
    "import/no-named-export": "off",
    "import/no-namespace": "off",
    "import/no-nodejs-modules": "off",
    "import/no-relative-parent-imports": "off",
    "import/prefer-default-export": "off",
    "jest/require-hook": "off",
    "oxc/no-async-await": "off",
    "oxc/no-optional-chaining": "off",
    "oxc/no-rest-spread-properties": "off",

    "promise/prefer-await-to-then": "off",
    "react/forbid-component-props": "off",
    "react/jsx-filename-extension": ["error", { extensions: [".tsx"] }],
    "react/jsx-max-depth": "off",
    "react/jsx-no-literals": "off",
    "react/no-children-prop": "off",
    "react/no-multi-comp": "off",
    "react/react-in-jsx-scope": "off",
    "shadcn/no-arbitrary-values": ["error", { allow: ["layout"] }],
    "shadcn/no-inline-styles": "error",

    "shadcn/no-raw-colors": "error",

    "shadcn/no-restyle": ["error", { allow: ["layout"] }],
    "shadcn/no-unknown-classes": "error",
    "shadcn/require-static-classes": "error",
    "turbo/no-undeclared-env-vars": "error",
    "typescript/explicit-function-return-type": "off",
    "typescript/explicit-module-boundary-types": "off",

    "typescript/no-confusing-void-expression": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "typescript/prefer-readonly-parameter-types": "off",
    "typescript/promise-function-async": "off",
    "typescript/strict-boolean-expressions": "off",
    "unicorn/no-array-callback-reference": "off",
    "unicorn/no-array-for-each": "off",

    "unicorn/no-array-method-this-argument": "off",
    "unicorn/no-array-reduce": "off",
    "unicorn/no-nested-ternary": "off",
    "unicorn/no-null": "off",
    "unicorn/prefer-add-event-listener": "off",
    "unicorn/prefer-ternary": "off",
    "unicorn/switch-case-braces": "off",
    "unicorn/throw-new-error": "off",
    "vitest/prefer-lowercase-title": [
      "warn",
      { allowedPrefixes: ["Iso view", "Plan view"] },
    ],
  },
  settings: {
    "jsx-a11y": {
      attributes: {},
      components: {},
      polymorphicPropName: "as",
    },
    react: {
      formComponents: [],
      linkComponents: [],
    },
    vitest: {
      typecheck: false,
    },
  },
});
