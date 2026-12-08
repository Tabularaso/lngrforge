export function replyWithTitleSuggestions(reply, titles) {
  if (!Array.isArray(titles)) return reply;
  const missing = titles.filter((title) => typeof title === "string" && title.trim() && !reply.includes(title));
  return missing.length ? `${reply} Titelideen: ${missing.join(" · ")}` : reply;
}
