import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Generates collision-resistant unique IDs using Web Crypto (avoiding weak Math.random()).
 */
export function createUniqueId(prefix = "id"): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return `${prefix}-${cryptoObj.randomUUID().slice(0, 12)}`;
  }
  const bytes = new Uint8Array(6);
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}-${Date.now().toString(36)}-${hex}`;
}

export function formatLKR(amount: number): string {
  const abs = Math.abs(Math.round(amount));
  const formatted = abs.toLocaleString("en-LK");
  return amount < 0 ? `− Rs. ${formatted}` : `Rs. ${formatted}`;
}

export function formatLiters(liters: number): string {
  return `${liters.toFixed(2)} L`;
}

export function formatWeightKg(kg: number): string {
  return `${kg.toLocaleString("en-LK")} kg`;
}
