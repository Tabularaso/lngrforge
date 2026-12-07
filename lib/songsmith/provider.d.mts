export interface SongsmithModelTurn {
  reply: string;
  briefing: Record<"occasion" | "recipient" | "language" | "genre" | "mood" | "vocals" | "story" | "duration" | "wishes" | "title", string>;
  artifacts: { lyrics: string; style: string };
  nextField: "occasion" | "recipient" | "language" | "genre" | "mood" | "vocals" | "story" | "duration" | "wishes" | "title" | null;
  titles: string[];
  mode: "model";
  notice: string;
  model: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null;
}
export function validateProviderTurn(value: unknown): SongsmithModelTurn;
export function createGroqProvider(options: { apiKey: string; model?: string; fetchImpl?: typeof fetch }): (input: Record<string, unknown> & { history: Array<{ role: "user" | "assistant"; content: string }>; message: string; briefing: Record<string, string>; artifacts: { lyrics: string; style: string }; nextField: string | null; action: "chat" | "generate" }) => Promise<SongsmithModelTurn>;
export const AI_LIMITS: Readonly<{ maxInputChars: number; maxHistory: number; maxOutputTokens: number }>;

