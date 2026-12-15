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
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -6;
  compressor.knee.value = 4;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.002;
  compressor.release.value = 0.08;
  const master = context.createGain();
  master.gain.value = 1;
  compressor.connect(master);
  master.connect(context.destination);

  const chime = (start: number, frequency: number, duration: number) => {
    const tone = context.createOscillator();
    const bright = context.createOscillator();
    const brightGain = context.createGain();
    const gain = context.createGain();
    tone.type = "triangle";
    bright.type = "square";
    tone.frequency.setValueAtTime(frequency * 1.04, start);
    tone.frequency.exponentialRampToValueAtTime(frequency, start + 0.06);
    bright.frequency.value = frequency * 2;
    brightGain.gain.value = 0.08;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.98, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    tone.connect(gain);
    bright.connect(brightGain);
    brightGain.connect(gain);
    gain.connect(compressor);
    tone.start(start);
    bright.start(start);
    tone.stop(start + duration + 0.02);
    bright.stop(start + duration + 0.02);
  };

  try {
    const phrase = [784, 988, 1318, 1568];
    for (let round = 0; round < 3; round += 1) {
      const base = now + round * 1.15;
      phrase.forEach((frequency, index) => {
        chime(base + index * 0.18, frequency, index === phrase.length - 1 ? 0.34 : 0.2);
      });
    }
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
    const timer = window.setInterval(() => void look(), 60000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", arm);
    };
  }, []);
}
