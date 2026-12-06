import { describe, it, expect } from "vitest";
import { peutNotifier } from "@/lib/jeu-ping";

describe("peutNotifier", () => {
  it("1re fois oui, puis non dans la fenêtre, puis oui après", () => {
    const m = new Map<string, number>();
    expect(peutNotifier(m, "1.1.1.1", 0, 1000)).toBe(true);
    expect(peutNotifier(m, "1.1.1.1", 999, 1000)).toBe(false);
    expect(peutNotifier(m, "1.1.1.1", 1000, 1000)).toBe(true);
  });
  it("deux visiteurs distincts sont indépendants", () => {
    const m = new Map<string, number>();
    expect(peutNotifier(m, "a", 0, 1000)).toBe(true);
    expect(peutNotifier(m, "b", 1, 1000)).toBe(true);
  });
  it("la mémoire reste bornée", () => {
    const m = new Map<string, number>();
    for (let i = 0; i < 2000; i++) peutNotifier(m, "ip" + i, i, 10_000_000);
    expect(m.size).toBeLessThanOrEqual(501);
  });
});
