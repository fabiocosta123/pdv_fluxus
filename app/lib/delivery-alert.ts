"use client";

import { useEffect, useRef } from "react";
import type { DeliveryOrderView } from "@/modules/delivery/types";

const seenIds = new Set<string>();
let primed = false;
let audio: AudioContext | null = null;
let awake = false;

export function rememberDeliveryOrder(id: string) {
  seenIds.add(id);
}

function audioContext() {
  const Context = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  if (!audio || audio.state === "closed") {
    audio = new Context();
    awake = false;
  }
  return audio;
}

function keepAwake(context: AudioContext) {
  if (awake) return;
  const buffer = context.createBuffer(1, 1, context.sampleRate);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const gain = context.createGain();
  gain.gain.value = 0;
  source.connect(gain);
  gain.connect(context.destination);
  source.start();
  awake = true;
}

export function armDeliveryAlert() {
  const context = audioContext();
  if (!context) return;
  const hold = () => {
    if (context.state === "running") keepAwake(context);
  };
  if (context.state === "suspended") {
    void context.resume().then(hold);
    return;
  }
  hold();
}

export async function playDeliveryAlert() {
  const context = audioContext();
  if (!context) return false;
  if (context.state === "suspended") {
    try {
      await context.resume();
    } catch {
      return false;
    }
  }
  if (context.state !== "running") return false;
  keepAwake(context);
  const now = context.currentTime;
  const beep = (start: number, frequency: number) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.24);
  };
  try {
    beep(now, 880);
    beep(now + 0.28, 1175);
    return true;
  } catch {
    return false;
  }
}

function unseenIds(ids: string[]) {
  if (!primed) {
    for (const id of ids) seenIds.add(id);
    primed = true;
    return [];
  }
  return ids.filter((id) => !seenIds.has(id));
}

export function useDeliveryAlert(onOrders?: (orders: DeliveryOrderView[]) => void) {
  const onOrdersRef = useRef(onOrders);
  onOrdersRef.current = onOrders;

  useEffect(() => {
    const arm = () => armDeliveryAlert();
    window.addEventListener("pointerdown", arm);
    let stopped = false;

    let looking = false;

    async function look() {
      if (looking || stopped) return;
      looking = true;
      try {
        const response = await fetch("/api/delivery?status=ABERTO", { cache: "no-store" });
        if (!response.ok || stopped) return;
        const orders = (await response.json()) as DeliveryOrderView[];
        if (!Array.isArray(orders) || stopped) return;
        onOrdersRef.current?.(orders);
        const fresh = unseenIds(orders.map((order) => order.id));
        if (fresh.length === 0) return;
        if (await playDeliveryAlert()) {
          for (const id of fresh) seenIds.add(id);
        }
      } catch {
        // Sem rede o alerta espera a próxima consulta.
      } finally {
        looking = false;
      }
    }

    void look();
    const timer = window.setInterval(() => void look(), 8000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", arm);
    };
  }, []);
}
