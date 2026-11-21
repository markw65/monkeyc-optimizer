declare module "src/xml.peggy" {
  export function parse(
    input: string,
    options: Record<string, unknown>
  ): [unknown, unknown, unknown];
}
