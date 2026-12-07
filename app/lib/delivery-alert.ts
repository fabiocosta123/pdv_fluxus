"use client";

import { useEffect, useRef } from "react";
import type { DeliveryOrderView } from "@/modules/delivery/types";

const seenIds = new Set<string>();
let primed = false;
let audio: AudioContext | null = null;

export function rememberDeliveryOrder(id: string) {
  seenIds.add(id);
}

export function armDeliveryAlert() {
  const Context = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Context) return;
  if (!audio) audio = new Context();
  if (audio.state === "suspended") void audio.resume();
}

export function playDeliveryAlert() {
  armDeliveryAlert();
  if (!audio) return;
  const context = audio;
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
  beep(now, 880);
  beep(now + 0.28, 1175);
}

function incoming(ids: string[]) {
  if (!primed) {
    for (const id of ids) seenIds.add(id);
    primed = true;
    return false;
  }
  const fresh = ids.some((id) => !seenIds.has(id));
  for (const id of ids) seenIds.add(id);
  return fresh;
}

export function useDeliveryAlert(onOrders?: (orders: DeliveryOrderView[]) => void) {
  const onOrdersRef = useRef(onOrders);
  onOrdersRef.current = onOrders;

  useEffect(() => {
    const arm = () => armDeliveryAlert();
    window.addEventListener("pointerdown", arm);
    let stopped = false;

    async function look() {
      try {
        const response = await fetch("/api/delivery?status=ABERTO");
        if (!response.ok || stopped) return;
        const orders = (await response.json()) as DeliveryOrderView[];
        if (!Array.isArray(orders) || stopped) return;
        onOrdersRef.current?.(orders);
        if (incoming(orders.map((order) => order.id))) playDeliveryAlert();
      } catch {
        // Sem rede o alerta espera a próxima consulta.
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
