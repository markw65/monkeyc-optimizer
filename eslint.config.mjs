import { createConfig } from "@markw65/project-utils";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const config = createConfig(
  {
    react: false,
    dirs: ["."],
    tsprojects: [`${__dirname}/tsconfig.json`],
  },
  {
    ignores: ["**/*.{js,cjs,mjs}"],
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  },
  {
    rules: {
      "import-x/no-cycle": "off",
    },
  }
);

export default config;
