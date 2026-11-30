"use client";

import { useEffect, useState } from "react";
import { money } from "@/app/finance/format";
import { connectScale, readScale, scaleSupported, ScalePortError } from "../scale-port";
import type { ScaleReading } from "../filizola";

type Props = {
  name: string;
  price: number;
  onConfirm: (kg: number) => void;
  onClose: () => void;
};

function kgLabel(value: number) {
  return value.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

function parseKg(value: string) {
  const kg = Number(value.trim().replace(",", "."));
  return Number.isFinite(kg) && kg > 0 ? Math.round(kg * 1000) / 1000 : null;
}

export function ScaleWeightDialog({ name, price, onConfirm, onClose }: Props) {
  const [reading, setReading] = useState<ScaleReading | null>(null);
  const [needsPort, setNeedsPort] = useState(false);
  const [manual, setManual] = useState("");
  const [showManual, setShowManual] = useState(false);
  const typed = parseKg(manual);

  useEffect(() => {
    if (!scaleSupported()) {
      setNeedsPort(true);
      return;
    }
    if (needsPort) return;
    let stopped = false;
    const poll = async () => {
      try {
        const next = await readScale();
        if (!stopped) {
          setReading(next);
          setNeedsPort(false);
        }
      } catch (error) {
        if (stopped) return;
        if (error instanceof ScalePortError && error.code === "needs-port") {
          setNeedsPort(true);
          return;
        }
        setReading({ status: "invalid" });
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 700);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [needsPort]);

  const stableKg = reading?.status === "stable" ? reading.kg : null;
  const kg = typed ?? stableKg;
  const statusText =
    needsPort && !scaleSupported()
      ? "Abra o caixa no Chrome deste computador."
      : needsPort
        ? "A balança ainda não foi escolhida neste navegador."
        : reading?.status === "unstable"
          ? "Peso instável. Espere o visor parar."
          : reading?.status === "empty"
            ? "Coloque o produto na balança."
            : reading?.status === "overload"
              ? "Peso acima do limite da balança."
              : reading?.status === "invalid"
                ? "A balança não respondeu. Confira o cabo."
                : stableKg
                  ? `${kgLabel(stableKg)} kg`
                  : "Lendo a balança...";

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6">
        <p className="text-[10px] font-black uppercase text-gray-400">Pesagem</p>
        <h2 className="mt-1 text-lg font-black uppercase text-gray-800">{name}</h2>
        <p className={`mt-4 text-3xl font-black ${stableKg ? "text-gray-800" : "text-gray-400"}`}>{statusText}</p>
        {kg != null && (
          <p className="mt-2 text-sm font-bold text-gray-600">
            Total {money(Math.round(price * kg))}
          </p>
        )}

        {scaleSupported() && (needsPort || reading?.status === "invalid") && (
          <button
            type="button"
            onClick={() => {
              void connectScale()
                .then(() => setNeedsPort(false))
                .catch(() => setReading({ status: "invalid" }));
            }}
            className="mt-5 w-full rounded-lg bg-sky-700 py-3 text-xs font-black uppercase text-white"
          >
            Conectar balança
          </button>
        )}

        {showManual ? (
          <label className="mt-5 block text-[10px] font-black uppercase text-gray-400">
            Peso em kg
            <input
              value={manual}
              onChange={(event) => setManual(event.target.value)}
              inputMode="decimal"
              placeholder="0,500"
              autoFocus
              className="mt-1 h-10 w-full rounded-lg border px-3 text-sm font-bold text-gray-800"
            />
          </label>
        ) : (
          <button
            type="button"
            onClick={() => setShowManual(true)}
            className="mt-4 text-xs font-black uppercase text-gray-500"
          >
            Digitar o peso
          </button>
        )}

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-lg border py-3 text-xs font-black uppercase text-gray-600"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={kg == null}
            onClick={() => kg != null && onConfirm(kg)}
            className="flex-1 rounded-lg bg-emerald-600 py-3 text-xs font-black uppercase text-white disabled:opacity-40"
          >
            Usar peso
          </button>
        </div>
      </div>
    </div>
  );
}
