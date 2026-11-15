import type { ValidateFunction } from "ajv";

/** The game file schema, compiled ahead of time (see compileValidator.ts) */
declare const validate: ValidateFunction;
export default validate;
