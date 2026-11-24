import { describe, expect, it } from "vitest";
import fixtureManifest from "./fixtures/heritg-v1/manifest.json?raw";
import fixturePeople from "./fixtures/heritg-v1/people.jsonl?raw";
import fixtureRelationships from "./fixtures/heritg-v1/relationships.jsonl?raw";
import fixtureTree from "./fixtures/heritg-v1/tree.json?raw";
import fixtureChecksums from "./fixtures/heritg-v1/checksums.sha256?raw";
import { exportArchive, exportGedcomText, importKind, readImportFile, type TreeSnapshot } from "./adapters";
import { encodeHeritgZip, heritgArchiveProtection } from "./heritgArchive";

const PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFklEQVR4nGP8z8DwnwEPYMInOWwkAQDDsgIEc2VKGQAAAABJRU5ErkJggg==";

const snapshot: TreeSnapshot = {
  title: "Keluarga Uji",
  people: [
    { id: "p1", displayName: "Slamet", gender: "male", createdAt: "2026-01-01T00:00:00.000Z", birthDate: "1940-03-12", birthDatePrecision: "exact", notes: "", addressLine: "", city: "Solo", province: "", country: "", postalCode: "", photoUrl: PNG_DATA_URL },
    { id: "p2", displayName: "Siti", gender: "female", createdAt: "2026-01-01T00:00:00.000Z", birthDate: "1944-07-01", birthDatePrecision: "month", notes: "Catatan", addressLine: "", city: "", province: "", country: "", postalCode: "" },
    { id: "p3", displayName: "Budi", gender: "male", createdAt: "2026-01-01T00:00:00.000Z", birthDate: "1966-01-15", deathDate: "2020-02-02", birthDatePrecision: "exact", notes: "", addressLine: "", city: "", province: "", country: "", postalCode: "" }
  ],
  relationships: [
    { id: "r1", fromPersonId: "p1", toPersonId: "p2", kind: "partner", subtype: "spouse", createdAt: "2026-01-01T00:00:00.000Z", marriageDate: "1962-05-20" },
    { id: "r2", fromPersonId: "p1", toPersonId: "p3", kind: "parent", subtype: "biologicalParent", createdAt: "2026-01-01T00:00:00.000Z" },
    { id: "r3", fromPersonId: "p2", toPersonId: "p3", kind: "parent", subtype: "biologicalParent", createdAt: "2026-01-01T00:00:00.000Z" }
  ]
};

const byName = (people: TreeSnapshot["people"]) => Object.fromEntries(people.map((person) => [person.displayName, person]));
const edges = (tree: TreeSnapshot) => {
  const names = new Map(tree.people.map((person) => [person.id, person.displayName]));
  return tree.relationships.map((item) => `${item.kind}:${item.subtype}:${names.get(item.fromPersonId)}>${names.get(item.toPersonId)}:${item.marriageDate ?? ""}`).sort();
};

describe("round trip through the archive formats", () => {
  it("restores the same records and the photo from a plain .heritg", async () => {
    const bytes = await exportArchive(snapshot, "");
    expect(importKind(bytes)).toBe("archive");
    expect(heritgArchiveProtection(bytes)).toBe("unencrypted");
    const restored = await readImportFile(bytes);
    expect(restored.title).toBe("Keluarga Uji");
    expect(restored.skippedTrees).toBe(0);
    expect(restored.people).toHaveLength(3);
    const people = byName(restored.people);
    expect(people.Slamet).toMatchObject({ birthDate: "1940-03-12", city: "Solo", gender: "male" });
    expect(people.Slamet!.photoUrl).toMatch(/^data:image\/png;base64,/);
    expect(people.Siti).toMatchObject({ birthDatePrecision: "month", notes: "Catatan" });
    expect(people.Budi).toMatchObject({ deathDate: "2020-02-02" });
    expect(edges(restored)).toEqual(edges(snapshot));
  });

  it("seals with a password, asks for it, and refuses a wrong one", async () => {
    const bytes = await exportArchive(snapshot, "rahasia-keluarga");
    expect(importKind(bytes)).toBe("archive");
    expect(heritgArchiveProtection(bytes)).toBe("encrypted");
    await expect(readImportFile(bytes)).rejects.toThrow(/password/i);
    await expect(readImportFile(bytes, "salah")).rejects.toThrow(/password/i);
    expect((await readImportFile(bytes, "rahasia-keluarga")).people).toHaveLength(3);
  });

  it("reads GEDCOM 7 text that it wrote", async () => {
    const text = exportGedcomText(snapshot);
    const bytes = new TextEncoder().encode(text);
    expect(importKind(bytes)).toBe("gedcom");
    const restored = await readImportFile(bytes);
    expect(restored.people.map((person) => person.displayName).sort()).toEqual(["Budi", "Siti", "Slamet"]);
    expect(edges(restored)).toEqual(edges(snapshot));
  });

  it("leaves out birth dates and photos when the privacy choices say so", () => {
    const text = exportGedcomText(snapshot, { birthDates: false, relationshipDates: false, photos: false, ages: false });
    expect(text).not.toContain("1940");
    expect(text).not.toContain("1962");
    expect(text).toContain("Slamet");
  });

  it("refuses an old iOS archive, and nonsense", async () => {
    await expect(readImportFile(new TextEncoder().encode("bukan arsip"))).rejects.toThrow();
    await expect(readImportFile(new Uint8Array([0x50, 0x4b, 0, 0, 1, 2, 3]))).rejects.toThrow();
  });
});

describe("the published HERITG v1 vector", () => {
  it("imports the archive files that the apps share", async () => {
    const encode = (text: string) => new TextEncoder().encode(text);
    const bytes = encodeHeritgZip(new Map([
      ["manifest.json", encode(fixtureManifest)],
      ["tree.json", encode(fixtureTree)],
      ["people.jsonl", encode(fixturePeople)],
      ["relationships.jsonl", encode(fixtureRelationships)],
      ["checksums.sha256", encode(fixtureChecksums)]
    ]));
    const restored = await readImportFile(bytes);
    expect(restored.people.length).toBe(fixturePeople.trim().split("\n").length);
    expect(restored.relationships.length).toBe(fixtureRelationships.trim().split("\n").length);
  });
});
