import { parseFilizolaFrame, type ScaleReading } from "./filizola";

const ENQ = 0x05;
const READ_TIMEOUT_MS = 800;

type ScaleSerialPort = {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open: (options: {
    baudRate: number;
    dataBits: number;
    stopBits: number;
    parity: "none";
  }) => Promise<void>;
};

type ScaleSerial = {
  getPorts: () => Promise<ScaleSerialPort[]>;
  requestPort: () => Promise<ScaleSerialPort>;
};

export class ScalePortError extends Error {
  constructor(
    message: string,
    readonly code: "unsupported" | "needs-port" | "io",
  ) {
    super(message);
  }
}

let port: ScaleSerialPort | null = null;
let queue: Promise<void> = Promise.resolve();

function browserSerial() {
  if (typeof navigator === "undefined" || !("serial" in navigator)) return null;
  return navigator.serial as ScaleSerial;
}

export function scaleSupported() {
  return browserSerial() !== null;
}

async function openGrantedPort() {
  const serial = browserSerial();
  if (!serial) {
    throw new ScalePortError("Este navegador não lê a balança. Use o Chrome do caixa.", "unsupported");
  }
  if (!port) {
    const granted = await serial.getPorts();
    port = granted[0] ?? null;
  }
  if (!port) {
    throw new ScalePortError("Conecte a balança neste navegador.", "needs-port");
  }
  if (!port.readable || !port.writable) {
    await port.open({ baudRate: 9600, dataBits: 8, stopBits: 1, parity: "none" });
  }
  return port;
}

export async function connectScale() {
  const serial = browserSerial();
  if (!serial) {
    throw new ScalePortError("Este navegador não lê a balança. Use o Chrome do caixa.", "unsupported");
  }
  port = await serial.requestPort();
  if (!port.readable || !port.writable) {
    await port.open({ baudRate: 9600, dataBits: 8, stopBits: 1, parity: "none" });
  }
  return port;
}

async function readFrame(current: ScaleSerialPort) {
  const writer = current.writable?.getWriter();
  if (!writer) throw new ScalePortError("A porta da balança não está aberta.", "io");
  try {
    await writer.write(new Uint8Array([ENQ]));
  } finally {
    writer.releaseLock();
  }

  const reader = current.readable?.getReader();
  if (!reader) throw new ScalePortError("A porta da balança não está aberta.", "io");
  const chunks: number[] = [];
  const timer = setTimeout(() => {
    void reader.cancel().catch(() => undefined);
  }, READ_TIMEOUT_MS);
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(...value);
        if (value.includes(0x03) || chunks.includes(0x03)) break;
      }
    }
  } catch {
    return Uint8Array.from(chunks);
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
  return Uint8Array.from(chunks);
}

async function readOnce(): Promise<ScaleReading> {
  try {
    const current = await openGrantedPort();
    const frame = await readFrame(current);
    return parseFilizolaFrame(frame) ?? { status: "invalid" };
  } catch (error) {
    if (error instanceof ScalePortError) throw error;
    port = null;
    throw new ScalePortError("Não foi possível ler a balança. Confira o cabo e a porta.", "io");
  }
}

export function readScale() {
  const run = queue.then(readOnce, readOnce);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
