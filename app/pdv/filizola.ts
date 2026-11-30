export type ScaleReading =
  | { status: "stable"; kg: number }
  | { status: "unstable" }
  | { status: "empty" }
  | { status: "overload" }
  | { status: "invalid" };

const STX = 0x02;
const ETX = 0x03;

function readingFromBody(body: string): ScaleReading {
  if (!body) return { status: "invalid" };
  if (/^I+$/i.test(body)) return { status: "unstable" };
  if (/^N+$/i.test(body)) return { status: "empty" };
  if (/^S+$/i.test(body)) return { status: "overload" };

  const weightField = body.length <= 6 ? body : body.slice(1, 6);
  if (weightField.includes("-") || body.startsWith("-")) return { status: "empty" };

  const grams = Number(weightField.trim());
  if (!Number.isFinite(grams)) return { status: "invalid" };
  if (grams <= 0) return { status: "empty" };
  if (grams > 30000) return { status: "overload" };
  return { status: "stable", kg: Math.round(grams) / 1000 };
}

export function parseFilizolaFrame(bytes: Uint8Array): ScaleReading | null {
  const start = bytes.indexOf(STX);
  if (start < 0) return null;
  const end = bytes.indexOf(ETX, start + 1);
  if (end < 0) return null;
  const body = new TextDecoder("ascii").decode(bytes.subarray(start + 1, end));
  return readingFromBody(body);
}
