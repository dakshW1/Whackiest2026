import type {
  Alert, Audit, Call, CheckIn, Appointment, Consent, Digest, Elder, Family, FamilyCall, Medication, MedLog, Member, Memory, Message, Need, Nudge, Occasion, Reminder, Turn, Vital, Story, StoryAsk, GameResult, Vendor, Errand, Automation, DayAdvisory, Bill, FamilyPlan, FamilyBrief, Bridge, HouseholdService, ServiceLog, HisaabPayment, LabTest, FastDay, HealthCheck, WatchDay,
} from "@kaiseho/shared";
import type { Repo } from "./index";

/**
 * In-process store with the same shapes as the DynamoDB tables. Data is lost on restart unless
 * SqliteRepo wraps it: every collection is a Map, so SqliteRepo can persist each one generically.
 */
export class MemoryRepo implements Repo {
  private families = new Map<string, Family>();
  private members = new Map<string, Member>(); // key familyId#memberId
  private elders = new Map<string, Elder>();
  private meds = new Map<string, Medication>(); // elderId#medId
  private medLogs = new Map<string, MedLog>(); // elderId#sk
  private checkIns = new Map<string, CheckIn>(); // elderId#callId
  private calls = new Map<string, Call>(); // elderId#callId
  private memories = new Map<string, Memory>(); // elderId#memoryId
  private alerts = new Map<string, Alert>();
  private messages = new Map<string, Message>(); // elderId#messageId
  private audit = new Map<string, Audit>(); // elderId#sk, insertion order = time order
  private turns = new Map<string, Turn[]>(); // callId -> turns
  private consents = new Map<string, Consent>(); // elderId#consentId
  private reminders = new Map<string, Reminder>();
  private familyCalls = new Map<string, FamilyCall>(); // id
  private nudges = new Map<string, Nudge>();
  private digests = new Map<string, Digest>(); // digestId
  private appointments = new Map<string, Appointment>();
  private occasions = new Map<string, Occasion>(); // familyId#occasionId
  private vitals = new Map<string, Vital>();
  private needs = new Map<string, Need>();
  private stories = new Map<string, Story>();
  private storyAsks = new Map<string, StoryAsk>();
  private games = new Map<string, GameResult>();
  private vendors = new Map<string, Vendor>(); // familyId#vendorId
  private errands = new Map<string, Errand>();
  private automations = new Map<string, Automation>(); // familyId#automationId
  private advisories = new Map<string, DayAdvisory>(); // elderId#date
  private bills = new Map<string, Bill>();
  private plans = new Map<string, FamilyPlan>();
  private briefs = new Map<string, FamilyBrief>();
  private bridges = new Map<string, Bridge>();
  private services = new Map<string, HouseholdService>();
  private serviceLogs = new Map<string, ServiceLog>(); // elderId#serviceId#date
  private hisaab = new Map<string, HisaabPayment>(); // elderId#serviceId#month
  private labTests = new Map<string, LabTest>();
  private fastDays = new Map<string, FastDay>(); // elderId#date
  private healthChecks = new Map<string, HealthCheck>();
  private watchDays = new Map<string, WatchDay>(); // elderId#date

  async putFamily(f: Family) { this.families.set(f.familyId, f); }
  async getFamily(id: string) { return this.families.get(id); }
  async putMember(m: Member) { this.members.set(`${m.familyId}#${m.memberId}`, m); }
  async listMembers(familyId: string) { return [...this.members.values()].filter((m) => m.familyId === familyId); }

  async putElder(e: Elder) { this.elders.set(e.elderId, e); }
  async getElder(id: string) { return this.elders.get(id); }
  async listEldersByFamily(familyId: string) { return [...this.elders.values()].filter((e) => e.familyId === familyId); }
  async listAllElders() { return [...this.elders.values()]; }

  async putMedication(m: Medication) { this.meds.set(`${m.elderId}#${m.medId}`, m); }
  async deleteMedication(elderId: string, medId: string) { this.meds.delete(`${elderId}#${medId}`); }
  async listMedications(elderId: string) { return [...this.meds.values()].filter((m) => m.elderId === elderId); }
  async putMedLog(l: MedLog) { this.medLogs.set(`${l.elderId}#${l.sk}`, l); }
  async listMedLogs(elderId: string, sinceDate?: string) {
    return [...this.medLogs.values()].filter((l) => l.elderId === elderId && (!sinceDate || l.date >= sinceDate));
  }

  async getCheckIn(elderId: string, callId: string) { return this.checkIns.get(`${elderId}#${callId}`); }
  async putCheckIn(c: CheckIn) { this.checkIns.set(`${c.elderId}#${c.callId}`, c); }
  async listCheckIns(elderId: string, sinceDate?: string) {
    return [...this.checkIns.values()]
      .filter((c) => c.elderId === elderId && (!sinceDate || c.date >= sinceDate))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  async putCall(c: Call) { this.calls.set(`${c.elderId}#${c.callId}`, c); }
  async getCall(elderId: string, callId: string) { return this.calls.get(`${elderId}#${callId}`); }
  async listCalls(elderId: string) {
    return [...this.calls.values()].filter((c) => c.elderId === elderId).sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
  }
  async getCallByConversation(conversationId: string) { return [...this.calls.values()].find((c) => c.conversationId === conversationId); }

  async putTurns(turns: Turn[]) { if (turns[0]) this.turns.set(turns[0].callId, turns); }
  async listTurns(callId: string) { return this.turns.get(callId) ?? []; }
  async purgeTurns(now: string) {
    let n = 0;
    for (const [k, ts] of this.turns) if (ts[0] && ts[0].purgeAt <= now) { this.turns.delete(k); n += ts.length; }
    return n;
  }

  async putConsent(c: Consent) { this.consents.set(`${c.elderId}#${c.consentId}`, c); }
  async getLatestConsent(elderId: string) { return [...this.consents.values()].filter((c) => c.elderId === elderId).at(-1); }
  async putReminder(r: Reminder) { this.reminders.set(r.reminderId, r); }
  async listReminders(elderId: string) { return [...this.reminders.values()].filter((r) => r.elderId === elderId); }
  async putFamilyCall(f: FamilyCall) { this.familyCalls.set(f.id, f); }
  async listFamilyCalls(elderId: string, since?: string) { return [...this.familyCalls.values()].filter((f) => f.elderId === elderId && (!since || f.at >= since)); }
  async putNudge(n: Nudge) { this.nudges.set(n.nudgeId, n); }
  async putDigest(d: Digest) { this.digests.delete(d.digestId); this.digests.set(d.digestId, d); }
  async putVital(v: Vital) { this.vitals.set(v.vitalId, v); }
  async listVitals(elderId: string, sinceDate?: string) {
    return [...this.vitals.values()].filter((v) => v.elderId === elderId && (!sinceDate || v.date >= sinceDate)).sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));
  }
  async putStory(x: Story) { this.stories.set(x.storyId, x); }
  async listStories(elderId: string) { return [...this.stories.values()].filter((x) => x.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async putStoryAsk(x: StoryAsk) { this.storyAsks.set(x.askId, x); }
  async listStoryAsks(elderId: string) { return [...this.storyAsks.values()].filter((x) => x.elderId === elderId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); }
  async putGame(g: GameResult) { this.games.set(g.gameId, g); }
  async listGames(elderId: string, sinceDate?: string) { return [...this.games.values()].filter((g) => g.elderId === elderId && (!sinceDate || g.date >= sinceDate)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); }
  async putVendor(v: Vendor) { this.vendors.set(`${v.familyId}#${v.vendorId}`, v); }
  async getVendor(familyId: string, vendorId: string) { return this.vendors.get(`${familyId}#${vendorId}`); }
  async listVendors(familyId: string) { return [...this.vendors.values()].filter((v) => v.familyId === familyId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); }
  async deleteVendor(familyId: string, vendorId: string) { this.vendors.delete(`${familyId}#${vendorId}`); }
  async putErrand(e: Errand) { this.errands.set(e.errandId, e); }
  async getErrand(elderId: string, id: string) { const e = this.errands.get(id); return e?.elderId === elderId ? e : undefined; }
  async listErrands(elderId: string) { return [...this.errands.values()].filter((e) => e.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async getErrandByConversation(conversationId: string) { return [...this.errands.values()].find((e) => e.attempts.some((x) => x.conversationId === conversationId)); }
  async putAutomation(a: Automation) { this.automations.set(`${a.familyId}#${a.automationId}`, a); }
  async getAutomation(familyId: string, id: string) { return this.automations.get(`${familyId}#${id}`); }
  async listAutomations(familyId: string) { return [...this.automations.values()].filter((a) => a.familyId === familyId); }
  async putAdvisory(a: DayAdvisory) { this.advisories.set(`${a.elderId}#${a.date}`, a); }
  async getAdvisory(elderId: string, date: string) { return this.advisories.get(`${elderId}#${date}`); }
  async listAdvisories(elderId: string) { return [...this.advisories.values()].filter((a) => a.elderId === elderId).sort((a, b) => b.date.localeCompare(a.date)); }
  async putBill(b: Bill) { this.bills.set(b.billId, b); }
  async getBill(elderId: string, id: string) { const b = this.bills.get(id); return b?.elderId === elderId ? b : undefined; }
  async listBills(elderId: string) { return [...this.bills.values()].filter((b) => b.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async putPlan(p: FamilyPlan) { this.plans.set(p.planId, p); }
  async listPlans(familyId: string) { return [...this.plans.values()].filter((p) => p.familyId === familyId).sort((a, b) => `${a.date}${a.time ?? ""}`.localeCompare(`${b.date}${b.time ?? ""}`)); }
  async deletePlan(familyId: string, planId: string) { if (this.plans.get(planId)?.familyId === familyId) this.plans.delete(planId); }
  async putBrief(b: FamilyBrief) { this.briefs.set(b.briefId, b); }
  async listBriefs(elderId: string) { return [...this.briefs.values()].filter((b) => b.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async putBridge(b: Bridge) { this.bridges.set(b.bridgeId, b); }
  async getBridge(id: string) { return this.bridges.get(id); }
  async listBridges(elderId: string) { return [...this.bridges.values()].filter((b) => b.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async putService(s: HouseholdService) { this.services.set(s.serviceId, s); }
  async listServices(elderId: string) { return [...this.services.values()].filter((s) => s.elderId === elderId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); }
  async putServiceLog(l: ServiceLog) { this.serviceLogs.set(`${l.elderId}#${l.serviceId}#${l.date}`, l); }
  async listServiceLogs(elderId: string, since?: string) { return [...this.serviceLogs.values()].filter((l) => l.elderId === elderId && (!since || l.date >= since)).sort((a, b) => a.date.localeCompare(b.date)); }
  async putHisaabPayment(p: HisaabPayment) { this.hisaab.set(`${p.elderId}#${p.serviceId}#${p.month}`, p); }
  async listHisaabPayments(elderId: string) { return [...this.hisaab.values()].filter((p) => p.elderId === elderId); }
  async putLabTest(t: LabTest) { this.labTests.set(`${t.elderId}#${t.testId}`, t); }
  async listLabTests(elderId: string) { return [...this.labTests.values()].filter((t) => t.elderId === elderId); }
  async putFastDay(f: FastDay) { this.fastDays.set(`${f.elderId}#${f.date}`, f); }
  async listFastDays(elderId: string) { return [...this.fastDays.values()].filter((f) => f.elderId === elderId).sort((a, b) => a.date.localeCompare(b.date)); }
  async putHealthCheck(h: HealthCheck) { this.healthChecks.set(h.checkId, h); }
  async listHealthChecks(elderId: string) { return [...this.healthChecks.values()].filter((h) => h.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async putWatchDay(d: WatchDay) { this.watchDays.set(`${d.elderId}#${d.date}`, d); }
  async getWatchDay(elderId: string, date: string) { return this.watchDays.get(`${elderId}#${date}`); }
  async listWatchDays(elderId: string, since?: string) { return [...this.watchDays.values()].filter((d) => d.elderId === elderId && (!since || d.date >= since)).sort((a, b) => a.date.localeCompare(b.date)); }
  async putNeed(n: Need) { this.needs.set(n.needId, n); }
  async getNeed(elderId: string, needId: string) { const n = this.needs.get(needId); return n?.elderId === elderId ? n : undefined; }
  async listNeeds(elderId: string) { return [...this.needs.values()].filter((n) => n.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async putOccasion(o: Occasion) { this.occasions.set(`${o.familyId}#${o.occasionId}`, o); }
  async listOccasions(familyId: string) { return [...this.occasions.values()].filter((o) => o.familyId === familyId); }
  async deleteOccasion(familyId: string, occasionId: string) { this.occasions.delete(`${familyId}#${occasionId}`); }
  async putAppointment(a: Appointment) { this.appointments.set(a.appointmentId, a); }
  async getAppointment(elderId: string, id: string) { const a = this.appointments.get(id); return a?.elderId === elderId ? a : undefined; }
  async listAppointments(elderId: string) { return [...this.appointments.values()].filter((a) => a.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async listDigests(elderId: string) { return [...this.digests.values()].filter((d) => d.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async listNudges(elderId: string) {
    return [...this.nudges.values()].filter((n) => n.elderId === elderId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async putMemory(m: Memory) { this.memories.set(`${m.elderId}#${m.memoryId}`, m); }
  async getMemory(elderId: string, memoryId: string) { return this.memories.get(`${elderId}#${memoryId}`); }
  async listMemories(elderId: string) { return [...this.memories.values()].filter((m) => m.elderId === elderId); }

  async putAlert(a: Alert) { this.alerts.set(a.alertId, a); }
  async getAlert(id: string) { return this.alerts.get(id); }
  async listAlerts(familyId: string) {
    return [...this.alerts.values()].filter((a) => a.familyId === familyId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async putMessage(m: Message) { this.messages.set(`${m.elderId}#${m.messageId}`, m); }
  async getMessage(elderId: string, messageId: string) { return this.messages.get(`${elderId}#${messageId}`); }
  async listMessages(elderId: string) {
    return [...this.messages.values()].filter((m) => m.elderId === elderId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async putAudit(a: Audit) {
    this.audit.set(`${a.elderId}#${a.sk}`, a);
    if (this.audit.size > 5000) this.audit.delete(this.audit.keys().next().value!);
  }
  async listAudit(elderId: string) { return [...this.audit.values()].filter((a) => a.elderId === elderId).reverse(); }

  async deleteFamilyData(familyId: string) {
    const elderIds = new Set((await this.listEldersByFamily(familyId)).map((e) => e.elderId));
    const dropByElder = <T extends { elderId: string }>(m: Map<string, T>) => {
      for (const [k, v] of m) if (elderIds.has(v.elderId)) m.delete(k);
    };
    dropByElder(this.meds); dropByElder(this.medLogs); dropByElder(this.checkIns); dropByElder(this.calls);
    dropByElder(this.memories); dropByElder(this.messages); dropByElder(this.elders);
    dropByElder(this.audit);
    for (const [k, ts] of this.turns) if (ts[0] && elderIds.has(ts[0].elderId)) this.turns.delete(k);
    dropByElder(this.consents);
    for (const [k, r] of this.reminders) if (elderIds.has(r.elderId)) this.reminders.delete(k);
    for (const [k, f] of this.familyCalls) if (f.familyId === familyId) this.familyCalls.delete(k);
    for (const [k, n] of this.nudges) if (elderIds.has(n.elderId)) this.nudges.delete(k);
    for (const [k, d] of this.digests) if (d.familyId === familyId) this.digests.delete(k);
    for (const [k, a] of this.appointments) if (a.familyId === familyId) this.appointments.delete(k);
    for (const [k, o] of this.occasions) if (o.familyId === familyId) this.occasions.delete(k);
    for (const [k, v] of this.vitals) if (elderIds.has(v.elderId)) this.vitals.delete(k);
    for (const [k, n] of this.needs) if (n.familyId === familyId) this.needs.delete(k);
    dropByElder(this.stories); dropByElder(this.storyAsks); dropByElder(this.games);
    for (const [k, v] of this.vendors) if (v.familyId === familyId) this.vendors.delete(k);
    for (const [k, e] of this.errands) if (e.familyId === familyId) this.errands.delete(k);
    for (const [k, a] of this.automations) if (a.familyId === familyId) this.automations.delete(k);
    dropByElder(this.advisories); dropByElder(this.briefs); dropByElder(this.bridges); dropByElder(this.services); dropByElder(this.serviceLogs);
    dropByElder(this.hisaab); dropByElder(this.labTests); dropByElder(this.fastDays); dropByElder(this.healthChecks); dropByElder(this.watchDays);
    for (const [k, b] of this.bills) if (b.familyId === familyId) this.bills.delete(k);
    for (const [k, p] of this.plans) if (p.familyId === familyId) this.plans.delete(k);
    for (const [k, a] of this.alerts) if (a.familyId === familyId) this.alerts.delete(k);
    for (const [k, m] of this.members) if (m.familyId === familyId) this.members.delete(k);
    this.families.delete(familyId);
  }

  async clearAll() {
    for (const v of Object.values(this)) if (v instanceof Map) v.clear();
  }
}

