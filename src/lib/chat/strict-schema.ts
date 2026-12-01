import { jsonSchema, zodSchema, type Schema } from "ai";
import type { z } from "zod";

/**
 * A studio tool's input for `strict: true` tools: the model is shown a JSON
 * Schema that strict tool calling accepts, and the input is still checked by
 * the full Zod schema.
 *
 * Strict tool calling (Anthropic's structured outputs, OpenAI's strict
 * function calling) constrains the model to the schema it is sent, so an
 * off-vocabulary tag or broken JSON can no longer be generated. It also
 * refuses some JSON Schema keywords outright: Anthropic answers a 400 for
 * `minLength`, `maxLength`, `minimum`, `maximum`, `multipleOf`, `maxItems` and
 * a `minItems` above 1, and needs every object closed
 * (`additionalProperties: false`). So the schema sent to the model:
 * - drops those keywords, and says each one in the property's description
 *   instead, as Anthropic's own SDK helpers do;
 * - closes every object and lists every property as required, so an optional
 *   field must be sent, as null where the Zod schema allows it.
 *
 * The Zod schema stays the validator, unchanged: bounds, the tag vocabulary
 * and the preprocessing still apply, a model without strict mode is still
 * caught, and its error message is what the model reads to retry. It also
 * re-validates every saved chat (validateUIMessages in the chat route), so it
 * may stay looser than the wire schema where old messages need it.
 */
export function strictInput<T>(schema: z.ZodType<T>): Schema<T> {
  const base = zodSchema(schema);
  return jsonSchema<T>(async () => forStrict(await base.jsonSchema) as never, {
    validate: base.validate!,
  });
}

type Node = Record<string, unknown>;

/** Keywords strict tool calling refuses, and how each reads in a description. */
const UNSUPPORTED: Record<string, (value: unknown) => string> = {
  minLength: (n) => `at least ${n} characters`,
  maxLength: (n) => `at most ${n} characters`,
  minimum: (n) => `at least ${n}`,
  maximum: (n) => `at most ${n}`,
  exclusiveMinimum: (n) => `more than ${n}`,
  exclusiveMaximum: (n) => `less than ${n}`,
  multipleOf: (n) => `a multiple of ${n}`,
  maxItems: (n) => `at most ${n} items`,
};

/** The JSON Schema strict tool calling accepts, from the one Zod produces. Exported for the tests. */
export function forStrict(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(forStrict);
  if (node === null || typeof node !== "object") return node;

  const out: Node = {};
  const limits: string[] = [];
  for (const [key, value] of Object.entries(node as Node)) {
    if (key in UNSUPPORTED) {
      limits.push(UNSUPPORTED[key](value));
    } else if (key === "minItems" && typeof value === "number" && value > 1) {
      limits.push(`at least ${value} items`);
      out.minItems = 1;
    } else if (key === "properties" && value && typeof value === "object") {
      out.properties = Object.fromEntries(
        Object.entries(value as Node).map(([name, property]) => [name, forStrict(property)]),
      );
    } else {
      out[key] = forStrict(value);
    }
  }
  if (limits.length > 0) {
    const said = typeof out.description === "string" ? `${out.description} ` : "";
    out.description = `${said}(${limits.join(", ")})`;
  }
  if (out.type === "object" || out.properties) {
    out.additionalProperties = false;
    out.required = Object.keys((out.properties as Node | undefined) ?? {});
  }
  return out;
}
