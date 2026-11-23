import { createConfig } from "@markw65/project-utils";

const config = createConfig(
  {
    react: false,
    dirs: ["."],
  },
  { rules: { "import-x/no-cycle": "off" } }
);

export default config;
