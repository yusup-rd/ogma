import {
  countTokens,
  setMergeCacheSize,
} from "gpt-tokenizer/encoding/o200k_harmony";
import { z } from "zod";

// Do not keep fragments of private CVs in the tokenizer's merge cache.
setMergeCacheSize(0);
const options = { disallowedSpecial: new Set<string>() };
const count = (text: string) => countTokens(text, options);

// GPT-OSS uses o200k. Groq also renders the strict schema into the prompt.
// Leave room for provider formatting, system tokens and hidden reasoning.
export const providerSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { reused: "ref" });

export function tokenBudget(
  instructions: string,
  input: unknown,
  schema: z.ZodType,
  completion: number,
) {
  const prompt =
    count(instructions) +
    count(JSON.stringify(input)) +
    Math.ceil(1.25 * count(JSON.stringify(providerSchema(schema)))) +
    512;
  return { prompt, completion, fits: prompt + completion <= 8000 };
}
