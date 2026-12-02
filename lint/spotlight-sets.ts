import { definePlugin, defineRule } from "@oxlint/plugins";

const sets = new Set(["hops", "structures"]);

const spotlightSets = defineRule({
  create: (context) => ({
    MemberExpression: (node) => {
      if (
        !node.computed &&
        node.object.type === "Identifier" &&
        /spotlight/iu.test(node.object.name) &&
        node.property.type === "Identifier" &&
        sets.has(node.property.name)
      ) {
        context.report({
          message:
            "Read a spotlight's hops and structures through fadingOf in fading.ts.",
          node,
        });
      }
    },
  }),
});

const plugin = definePlugin({
  meta: { name: "axonometric" },
  rules: { "spotlight-sets": spotlightSets },
});

export default plugin;
