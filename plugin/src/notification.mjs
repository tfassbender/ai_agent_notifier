export const EVENTS = ["done", "question"];

/** Longest text per field, in characters. Together always below the relay's limit of 3000 bytes. */
const MAX_LENGTH = { agent: 40, project: 60, message: 200, answer: 300 };

/**
 * The body for the relay, reduced to what the user wants to send.
 * Returns undefined if the user does not want this event.
 */
export function buildNotification(settings, event, fields) {
  if (!settings.events.includes(event)) return undefined;
  const body = { event };
  for (const [name, max] of Object.entries(MAX_LENGTH)) {
    if (!settings.show.includes(name)) continue;
    const text = shorten(fields[name], max);
    if (text) body[name] = text;
  }
  return body;
}

function shorten(text, max) {
  if (typeof text !== "string") return "";
  // Line breaks and control characters become spaces. Split by characters, so that emojis are not cut in half.
  const chars = [...text.replace(/[\s\p{Cc}]+/gu, " ").trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : chars.join("");
}
