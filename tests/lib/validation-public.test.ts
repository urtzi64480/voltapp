import { describe, it, expect } from "vitest";
import { EMAIL_RE, photosValides } from "@/lib/validation-public";

const BASE = "https://abc.supabase.co";
const ok = `${BASE}/storage/v1/object/public/demande-photos/user/photo-1.jpg`;

describe("photosValides", () => {
  it("accepte les fichiers du bucket demande-photos du projet", () => {
    expect(photosValides([ok], BASE)).toBe(true);
    expect(photosValides([], BASE)).toBe(true);
  });
  it("refuse javascript:, data:, sites tiers, autres buckets, traversée de dossier, espaces et guillemets", () => {
    for (const mauvais of [
      "javascript:alert(1)", "data:text/html,<script>1</script>", "https://evil.example/x.jpg",
      `${BASE}/storage/v1/object/public/documents/x.pdf`, `${BASE}/storage/v1/object/public/demande-photos/../documents/x`,
      `${ok}"onerror="x`, `${ok} x`, `${ok}<b>`,
    ]) expect(photosValides([mauvais], BASE)).toBe(false);
    expect(photosValides("pas un tableau", BASE)).toBe(false);
    expect(photosValides([42], BASE)).toBe(false);
    expect(photosValides([ok], "http://abc.supabase.co")).toBe(false);
  });
});

describe("EMAIL_RE", () => {
  it("accepte un e-mail normal, refuse espaces, chevrons et guillemets", () => {
    expect(EMAIL_RE.test("marie.dupont@example.fr")).toBe(true);
    for (const m of ["a b@x.fr", "<script>@x.fr", "a@x", 'a"@x.fr', "sans-arobase.fr"]) expect(EMAIL_RE.test(m)).toBe(false);
  });
});
