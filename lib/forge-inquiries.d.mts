export const MAX_INQUIRY_BODY_BYTES: number;
export function validateInquirySubmission(input: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; errors: string[] };
export function createLocalAcceptance(input: unknown): { ok: true; duplicate?: boolean; inquiryReference: string; mode?: string } | { ok: false; errors: string[] };
