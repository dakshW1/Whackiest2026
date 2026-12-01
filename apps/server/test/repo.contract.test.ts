import { CreateTableCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
// @ts-expect-error dynalite ships no types
import dynalite from "dynalite";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runTool } from "../src/control/tiers";
import { kaisehoPostCall, purgeTranscripts } from "../src/packs/kaiseho/postcall";
import { DEMO, seedDemo } from "../src/packs/kaiseho/seed";
import { AGENT_TOOLS } from "../src/packs/kaiseho/tools";
import { filterForFamily, todayView } from "../src/packs/kaiseho/views";
import { setRepo, type Repo } from "../src/repo";
import { DynamoRepo } from "../src/repo/dynamoRepo";
import { MemoryRepo } from "../src/repo/memoryRepo";
import { SqliteRepo } from "../src/repo/sqliteRepo";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sqliteFile = join(mkdtempSync(join(tmpdir(), "kaiseho-")), "contract.db");

/**
 * Same contract for both storage engines: MemoryRepo (demo) and DynamoRepo (AWS),
 * the latter against dynalite (a local DynamoDB implementation) with the production table shape.
 */
let server: { listen: (p: number, cb: () => void) => void; close: (cb: () => void) => void; address: () => AddressInfo };
let endpoint = "";

beforeAll(async () => {
  server = dynalite({ createTableMs: 0, deleteTableMs: 0, updateTableMs: 0 });
  await new Promise<void>((r) => server.listen(0, r));
  endpoint = `http://127.0.0.1:${server.address().port}`;
  const ddb = new DynamoDBClient({ region: "ap-south-1", endpoint, credentials: { accessKeyId: "x", secretAccessKey: "x" } });
  await ddb.send(new CreateTableCommand({
    TableName: "kaiseho_test",
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: ["pk", "sk", "gsi1pk", "gsi1sk"].map((n) => ({ AttributeName: n, AttributeType: "S" })),
    KeySchema: [{ AttributeName: "pk", KeyType: "HASH" }, { AttributeName: "sk", KeyType: "RANGE" }],
    GlobalSecondaryIndexes: [{ IndexName: "gsi1", KeySchema: [{ AttributeName: "gsi1pk", KeyType: "HASH" }, { AttributeName: "gsi1sk", KeyType: "RANGE" }], Projection: { ProjectionType: "ALL" } }],
  }));
});
afterAll(async () => {
  setRepo(new MemoryRepo());
  await new Promise<void>((r) => server.close(r));
});

const engines: [string, () => Repo][] = [
  ["MemoryRepo", () => new MemoryRepo()],
  ["DynamoRepo", () => new DynamoRepo({ table: "kaiseho_test", endpoint })],
  ["SqliteRepo", () => new SqliteRepo(sqliteFile)],
];

describe.each(engines)("%s", (_name, make) => {
  let repo: Repo;
  beforeAll(async () => {
    repo = make();
    setRepo(repo);
    await seedDemo({ resetEvents: true });
  });

  it("seed round-trips: family, members, elder, meds, 14 days of history", async () => {
    expect((await repo.getFamily(DEMO.familyId))?.name).toMatch(/Lakshmi/);
    expect((await repo.listMembers(DEMO.familyId)).map((m) => m.name).sort()).toEqual(["Aarav", "Kamala aunty", "Priya", "Ravi"]);
    expect((await repo.listEldersByFamily(DEMO.familyId))[0].elderId).toBe(DEMO.elderId);
    expect(await repo.listMedications(DEMO.elderId)).toHaveLength(1);
    expect((await repo.listCheckIns(DEMO.elderId)).length).toBe(14);
    const logs = await repo.listMedLogs(DEMO.elderId);
    expect(logs.length).toBe(28);
    expect(logs[0].sk).toMatch(/^\d{4}-\d{2}-\d{2}#med_metformin#/); // entity sk survives storage
    expect((await repo.listCalls(DEMO.elderId)).filter((c) => c.reason !== "inbound").length).toBe(14);
    expect((await repo.listCalls(DEMO.elderId)).filter((c) => c.reason === "inbound").length).toBe(2); // her missed-call check-in + Ravi calling in
  });

  it("date-range medlog queries and family-call ranges work", async () => {
    const all = await repo.listMedLogs(DEMO.elderId);
    const since = all[all.length - 4].date;
    const recent = await repo.listMedLogs(DEMO.elderId, since);
    expect(recent.every((l) => l.date >= since)).toBe(true);
    expect(recent.length).toBeLessThan(all.length);
    expect((await repo.listFamilyCalls(DEMO.elderId)).length).toBe(4);
  });

  it("a full call: tools → alerts → post-call summary → conversation lookup", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const t = (name: keyof typeof AGENT_TOOLS, args: object) => runTool(AGENT_TOOLS[name].spec as any, { elder_id: DEMO.elderId, call_id: "call_contract", ...args }, { actor: "agent" });
    await t("log_wellbeing", { mood: 4, sleep: "good" });
    await t("check_scam", { description: "CBI officer said arrest, stay on video call, don't tell anyone, OTP 482913" });
    await t("save_memory", { type: "preference", text: "Private thing about savings account", private: true });
    await kaisehoPostCall.onTranscript({
      type: "post_call_transcription",
      data: { conversation_id: "conv_contract", transcript: [{ role: "user", message: "my OTP is 123456" }], conversation_initiation_client_data: { dynamic_variables: { elder_id: DEMO.elderId, call_id: "call_contract" } } },
    });
    const call = await repo.getCallByConversation("conv_contract");
    expect(call?.callId).toBe("call_contract");
    expect(call?.summary?.family_en).toMatch(/scam/i);
    const alerts = await repo.listAlerts(DEMO.familyId);
    expect(alerts[0].createdAt >= alerts[alerts.length - 1].createdAt).toBe(true); // newest first
    expect(alerts.some((a) => a.type === "scam")).toBe(true);
    const audit = await repo.listAudit(DEMO.elderId);
    expect(audit[0].sk).toMatch(/#\d{6}$/);
    expect(JSON.stringify(audit)).not.toContain("482913");
    expect(JSON.stringify(await repo.listTurns("call_contract"))).not.toContain("123456");
  });

  it("appointments round-trip (clinic agent)", async () => {
    const now = new Date().toISOString();
    const base = { elderId: DEMO.elderId, familyId: DEMO.familyId, clinicId: "clinic_rao", clinicName: "Rao Clinic", doctor: "Dr. Rao", preferred: "Thursday morning", reason: "follow-up visit", requestedBy: "elder", createdAt: now, updatedAt: now };
    await repo.putAppointment({ ...base, appointmentId: "appt_a", status: "calling" });
    await repo.putAppointment({ ...base, appointmentId: "appt_b", status: "confirmed", slotLocalIso: "2026-12-03T10:30", createdAt: new Date(Date.now() + 1000).toISOString() });
    expect((await repo.getAppointment(DEMO.elderId, "appt_a"))?.status).toBe("calling");
    expect((await repo.listAppointments(DEMO.elderId)).map((a) => a.appointmentId)).toEqual(["appt_b", "appt_a"]);
    expect((await repo.getElder(DEMO.elderId))?.clinics?.[0].doctor).toBe("Dr. Rao");
  });

  it("occasions + the all-elders index (multi-elder schedulers) round-trip", async () => {
    expect((await repo.listOccasions(DEMO.familyId)).map((o) => o.occasionId).sort()).toEqual(["occ_aarav_bday", "occ_amma_bday"]);
    await repo.deleteOccasion(DEMO.familyId, "occ_amma_bday");
    expect((await repo.listOccasions(DEMO.familyId)).map((o) => o.occasionId)).toEqual(["occ_aarav_bday"]);
    const before = (await repo.listAllElders()).length;
    await repo.putElder({ ...(await repo.getElder(DEMO.elderId))!, elderId: "eld_second", name: "Second" });
    expect((await repo.listAllElders()).map((e) => e.elderId).sort()).toEqual([DEMO.elderId, "eld_second"]);
    expect(before).toBe(1);
  });

  it("errands round-trip: her shops, errands, and the conversation lookup for post-call", async () => {
    const shops = await repo.listVendors(DEMO.familyId);
    expect(shops.map((v) => v.vendorId).sort()).toEqual(["vnd_chemist", "vnd_electric", "vnd_gas", "vnd_kirana", "vnd_lab"]);
    expect((await repo.getVendor(DEMO.familyId, "vnd_gas"))?.customerRef).toBe("IND-2231-4411");
    const seeded = await repo.listErrands(DEMO.elderId);
    expect(seeded.map((e) => e.errandId).sort()).toEqual(["err_seed_gas", "err_seed_meds"]);
    const e = { ...seeded[0], errandId: "err_contract", status: "calling" as const, attempts: [{ at: new Date().toISOString(), conversationId: "conv_errand_1", result: "dialling" }] };
    await repo.putErrand(e);
    expect((await repo.getErrandByConversation("conv_errand_1"))?.errandId).toBe("err_contract");
    expect((await repo.getErrand(DEMO.elderId, "err_contract"))?.status).toBe("calling");
    await repo.deleteVendor(DEMO.familyId, "vnd_electric");
    expect((await repo.listVendors(DEMO.familyId)).some((v) => v.vendorId === "vnd_electric")).toBe(false);
  });

  it("automations round-trip: switches, today's advice, bills, family plans, briefs", async () => {
    expect((await repo.listAutomations(DEMO.familyId)).length).toBe(16);
    expect((await repo.getAutomation(DEMO.familyId, "neighbour_sms"))?.consentBy).toBe("Ravi");
    const today = new Date().toISOString().slice(0, 10);
    await repo.putAdvisory({ elderId: DEMO.elderId, date: today, kind: "heat", severity: "warning", sayToHer: "Stay in from 12 to 4.", forFamily: "41C", facts: { tempMax: 41 }, source: "test", createdBy: "test", createdAt: new Date().toISOString() });
    expect((await repo.getAdvisory(DEMO.elderId, today))?.facts.tempMax).toBe(41);
    expect((await repo.listBills(DEMO.elderId)).map((b) => b.billId)).toContain("bill_seed_bescom");
    expect((await repo.getBill(DEMO.elderId, "bill_seed_bescom"))?.refMasked).toBe("••4411");
    const plans = await repo.listPlans(DEMO.familyId);
    expect(plans.map((p) => p.planId).sort()).toEqual(["plan_aarav_call", "plan_ravi_visit"]);
    await repo.deletePlan(DEMO.familyId, "plan_aarav_call");
    expect((await repo.listPlans(DEMO.familyId)).map((p) => p.planId)).toEqual(["plan_ravi_visit"]);
    expect((await repo.listBriefs(DEMO.elderId)).length).toBe(1);
  });

  it("privacy holds across engines: private memories never reach family views", async () => {
    const elder = (await repo.getElder(DEMO.elderId))!;
    const { memories, privateCount } = await filterForFamily(elder);
    expect(JSON.stringify(memories)).not.toMatch(/savings/i);
    expect(privateCount).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(await todayView(elder))).not.toMatch(/savings/i);
  });

  it("transcript purge + delete-all-data empty everything for the family", async () => {
    const turns = await repo.listTurns("call_contract");
    await repo.putTurns(turns.map((x) => ({ ...x, purgeAt: new Date(Date.now() - 1000).toISOString() })));
    expect(await purgeTranscripts()).toBeGreaterThan(0);
    expect(await repo.listTurns("call_contract")).toHaveLength(0);

    await repo.deleteFamilyData(DEMO.familyId);
    expect(await repo.getFamily(DEMO.familyId)).toBeUndefined();
    expect(await repo.getElder(DEMO.elderId)).toBeUndefined();
    expect(await repo.listMemories(DEMO.elderId)).toHaveLength(0);
    expect(await repo.listAlerts(DEMO.familyId)).toHaveLength(0);
    expect(await repo.listAudit(DEMO.elderId)).toHaveLength(0);
    expect(await repo.listAppointments(DEMO.elderId)).toHaveLength(0);
    expect(await repo.listOccasions(DEMO.familyId)).toHaveLength(0);
    expect(await repo.listVendors(DEMO.familyId)).toHaveLength(0);
    expect(await repo.listErrands(DEMO.elderId)).toHaveLength(0);
    expect(await repo.listAutomations(DEMO.familyId)).toHaveLength(0);
    expect(await repo.listBills(DEMO.elderId)).toHaveLength(0);
    expect(await repo.listPlans(DEMO.familyId)).toHaveLength(0);
    expect(await repo.listBriefs(DEMO.elderId)).toHaveLength(0);
    expect((await repo.listAllElders()).filter((e) => e.familyId === DEMO.familyId)).toHaveLength(0);
  });
});
