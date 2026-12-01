import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DEMO, seedDemo } from "../src/packs/kaiseho/seed";
import { setRepo } from "../src/repo";
import { MemoryRepo } from "../src/repo/memoryRepo";
import { SqliteRepo } from "../src/repo/sqliteRepo";

/** The point of SqliteRepo: everything is still there after the server restarts. */
const dir = mkdtempSync(join(tmpdir(), "kaiseho-sqlite-"));
const fresh = (name: string) => join(dir, name);

afterAll(() => setRepo(new MemoryRepo()));

describe("SqliteRepo persistence", () => {
  it("the seeded demo survives a restart, row for row", async () => {
    const file = fresh("restart.db");
    const a = new SqliteRepo(file);
    setRepo(a);
    await seedDemo({ resetEvents: true });
    const before = {
      members: (await a.listMembers(DEMO.familyId)).map((m) => m.name).sort(),
      checkIns: await a.listCheckIns(DEMO.elderId),
      medLogs: (await a.listMedLogs(DEMO.elderId)).length,
      vitals: (await a.listVitals(DEMO.elderId)).length,
      vendors: (await a.listVendors(DEMO.familyId)).map((v) => v.vendorId),
      audit: (await a.listAudit(DEMO.elderId)).map((x) => x.sk),
    };
    const rows = a.size();
    a.close();

    const b = new SqliteRepo(file);
    expect(b.size()).toBe(rows);
    expect((await b.getFamily(DEMO.familyId))?.name).toMatch(/Lakshmi/);
    expect((await b.listMembers(DEMO.familyId)).map((m) => m.name).sort()).toEqual(before.members);
    expect(await b.listCheckIns(DEMO.elderId)).toEqual(before.checkIns);
    expect((await b.listMedLogs(DEMO.elderId)).length).toBe(before.medLogs);
    expect((await b.listVitals(DEMO.elderId)).length).toBe(before.vitals);
    expect((await b.listVendors(DEMO.familyId)).map((v) => v.vendorId)).toEqual(before.vendors);
    expect((await b.listAudit(DEMO.elderId)).map((x) => x.sk)).toEqual(before.audit);
    b.close();
  });

  it("updates in place and keeps insertion order (latest consent wins after a restart)", async () => {
    const file = fresh("order.db");
    const a = new SqliteRepo(file);
    const base = { elderId: "e1", callId: "c", dailyCalls: true, shareMedicines: true, shareWellbeing: true, shareMemories: true, at: "2026-12-01T00:00:00Z" };
    await a.putConsent({ ...base, consentId: "k1", preferredTime: "09:00" } as never);
    await a.putConsent({ ...base, consentId: "k2", preferredTime: "10:00" } as never);
    await a.putConsent({ ...base, consentId: "k1", preferredTime: "09:30" } as never); // edit of the older one
    a.close();
    const b = new SqliteRepo(file);
    expect((await b.getLatestConsent("e1"))?.consentId).toBe("k2");
    b.close();
  });

  it("deleting a family and purging transcripts really removes the rows", async () => {
    const file = fresh("privacy.db");
    const a = new SqliteRepo(file);
    setRepo(a);
    await seedDemo({ resetEvents: true });
    await a.putTurns([{ callId: "call_x", elderId: DEMO.elderId, seq: 0, speaker: "elder", text: "SECRET-TRANSCRIPT-LINE", ts: "2026-12-01T00:00:00Z", purgeAt: "2026-12-01T01:00:00Z" } as never]);
    expect(await a.purgeTurns("2026-12-02T00:00:00Z")).toBe(1);
    await a.deleteFamilyData(DEMO.familyId);
    a.close();

    const b = new SqliteRepo(file);
    expect(await b.getFamily(DEMO.familyId)).toBeUndefined();
    expect(await b.listCheckIns(DEMO.elderId)).toEqual([]);
    expect(await b.listTurns("call_x")).toEqual([]);
    b.close();
    // secure_delete: the purged text isn't left behind in the file's free pages.
    const bytes = readFileSync(file).toString("latin1") + (() => { try { return readFileSync(`${file}-wal`).toString("latin1"); } catch { return ""; } })();
    expect(bytes.includes("SECRET-TRANSCRIPT-LINE")).toBe(false);
  });

  it("clearAll (demo Reset) empties the file too", async () => {
    const file = fresh("reset.db");
    const a = new SqliteRepo(file);
    setRepo(a);
    await seedDemo({ resetEvents: true });
    await a.clearAll();
    expect(a.size()).toBe(0);
    a.close();
    expect(new SqliteRepo(file).size()).toBe(0);
  });
});
