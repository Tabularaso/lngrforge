export const DEFAULT_SONGSMITH_MODEL = "openai/gpt-oss-120b" as const;

export const SONGSMITH_PREVIEW_MODELS = [
  { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B · Referenz" },
  { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B" },
  { id: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B · Preview-Modell" },
] as const;

export type SongsmithModelId = (typeof SONGSMITH_PREVIEW_MODELS)[number]["id"];

export function isSongsmithModelId(value: unknown): value is SongsmithModelId {
  return typeof value === "string" && SONGSMITH_PREVIEW_MODELS.some((model) => model.id === value);
}
