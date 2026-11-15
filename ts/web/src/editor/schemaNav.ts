/** Finds what the game file schema says about a place in a game: hints for the editor */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Schema = Record<string, any>;

export type KeyHint = { key: string; description?: string };

export type PlaceHint = {
  description?: string;
  /** Values it can take, for choices */
  values?: unknown[];
  default?: unknown;
  /** The type of value, in words, e.g. "a number" */
  type?: string;
  /** Keys that can go inside it */
  keys: KeyHint[];
};

const TYPE_WORDS: Record<string, string> = {
  object: "a map",
  array: "a list",
  number: "a number",
  integer: "a whole number",
  boolean: "true or false",
  string: "text",
  null: "nothing",
};

export class SchemaNav {
  constructor(private root: Schema) {}

  private deref(s: Schema): Schema {
    let at = s;
    for (let i = 0; at?.$ref && i < 20; i++) {
      at = at.$ref
        .replace(/^#\//, "")
        .split("/")
        .reduce((node: Schema, key: string) => node?.[key], this.root);
    }
    return at ?? {};
  }

  /** The schemas a value must (or may) match, with references and alternatives expanded */
  private branches(s: Schema): Schema[] {
    const d = this.deref(s);
    const nested = [...(d.anyOf ?? []), ...(d.allOf ?? [])];
    return [d, ...nested.flatMap((b: Schema) => this.branches(b))];
  }

  /** The schemas for a path in a game, e.g. ["turn", "play", "check"] */
  at(path: string[]): Schema[] {
    let candidates: Schema[] = [this.root];
    for (const key of path) {
      const next: Schema[] = [];
      for (const c of candidates.flatMap((s) => this.branches(s))) {
        if (c.properties?.[key]) {
          next.push(c.properties[key]);
        } else if (
          typeof c.additionalProperties === "object" &&
          !c.properties?.[key]
        ) {
          next.push(c.additionalProperties);
        }
      }
      if (next.length === 0) {
        return [];
      }
      candidates = next;
    }
    return candidates;
  }

  /** What the schema says about a path, and what can go inside it */
  hint(path: string[]): PlaceHint {
    const all = this.at(path).flatMap((s) => [s, ...this.branches(s)]);
    const first = <T>(f: (s: Schema) => T | undefined) =>
      all.map(f).find((v) => v !== undefined);
    const keys = new Map<string, string | undefined>();
    for (const s of all) {
      for (const [key, prop] of Object.entries(
        (s.properties ?? {}) as Schema,
      )) {
        // `use` is only for a component under another name
        if (key === "use" && path.length > 0) {
          continue;
        }
        if (!keys.has(key) || keys.get(key) == null) {
          keys.set(
            key,
            prop.description ??
              this.branches(prop).find((b) => b.description)?.description,
          );
        }
      }
    }
    const values =
      first((s) => s.enum) ??
      (first((s) => ("const" in s ? [s.const] : undefined)) as
        | unknown[]
        | undefined);
    const types = [
      ...new Set(
        all
          .flatMap((s) => (Array.isArray(s.type) ? s.type : [s.type]))
          .filter((t): t is string => typeof t === "string" && t !== "null"),
      ),
    ];
    return {
      description: first((s) => s.description),
      values,
      default: first((s) => s.default),
      type: types.length
        ? types.map((t) => TYPE_WORDS[t] ?? t).join(" or ")
        : undefined,
      keys: [...keys].map(([key, description]) => ({ key, description })),
    };
  }
}
