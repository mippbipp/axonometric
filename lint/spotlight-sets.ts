import { definePlugin, defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";
import { Array as Arr } from "effect";

const sets = new Set(["hops", "structures"]);

const spotlightNamed = /spotlight/iu;

const keyOf = (key: ESTree.Node): string | undefined => {
  if (key.type === "Identifier") {
    return key.name;
  }

  return key.type === "Literal" && typeof key.value === "string"
    ? key.value
    : undefined;
};

const message =
  "Read a spotlight's hops and structures through fadingOf in fading.ts.";

const spotlightSets = defineRule({
  create: (context) => ({
    MemberExpression: (node) => {
      const named =
        (node.object.type === "Identifier" &&
          spotlightNamed.test(node.object.name)) ||
        (node.object.type === "MemberExpression" &&
          !node.object.computed &&
          node.object.property.type === "Identifier" &&
          spotlightNamed.test(node.object.property.name));

      if (named && sets.has(keyOf(node.property) ?? "")) {
        context.report({ message, node });
      }
    },
    VariableDeclarator: (node) => {
      if (
        node.id.type === "ObjectPattern" &&
        node.init?.type === "Identifier" &&
        spotlightNamed.test(node.init.name) &&
        Arr.some(
          node.id.properties,
          (property) =>
            property.type === "Property" && sets.has(keyOf(property.key) ?? "")
        )
      ) {
        context.report({ message, node });
      }
    },
  }),
});

const plugin = definePlugin({
  meta: { name: "axonometric" },
  rules: { "spotlight-sets": spotlightSets },
});

export default plugin;
