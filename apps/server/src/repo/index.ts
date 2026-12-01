import type {
  Alert, Audit, Call, CheckIn, Appointment, Consent, Digest, Elder, Family, FamilyCall, Medication, MedLog, Member, Memory, Message, Need, Nudge, Occasion, Vital, Reminder, Turn, Story, StoryAsk, GameResult, Vendor, Errand, Automation, DayAdvisory, Bill, FamilyPlan, FamilyBrief, Bridge, HouseholdService, ServiceLog, HisaabPayment, LabTest, FastDay, HealthCheck, WatchDay,
} from "@kaiseho/shared";
import { env } from "../env";
import { DynamoRepo } from "./dynamoRepo";
import { MemoryRepo } from "./memoryRepo";
import { SqliteRepo } from "./sqliteRepo";

/**
 * Every storage call goes through this interface (plan.md Section 0).
 * SqliteRepo = default, one file on disk; MemoryRepo = tests; DynamoRepo = AWS (Phase 4). Switch with DATA_STORE.
 */
export interface Repo {
  // families + members
  putFamily(f: Family): Promise<void>;
  getFamily(familyId: string): Promise<Family | undefined>;
  putMember(m: Member): Promise<void>;
  listMembers(familyId: string): Promise<Member[]>;

  // elders
  putElder(e: Elder): Promise<void>;
  getElder(elderId: string): Promise<Elder | undefined>;
  listEldersByFamily(familyId: string): Promise<Elder[]>;
  /** Every elder across families (schedulers; P2-12 multi-elder). */
  listAllElders(): Promise<Elder[]>;

  // medicines
  putMedication(m: Medication): Promise<void>;
  deleteMedication(elderId: string, medId: string): Promise<void>;
  listMedications(elderId: string): Promise<Medication[]>;
  putMedLog(l: MedLog): Promise<void>;
  listMedLogs(elderId: string, sinceDate?: string): Promise<MedLog[]>;

  // wellbeing
  getCheckIn(elderId: string, callId: string): Promise<CheckIn | undefined>;
  putCheckIn(c: CheckIn): Promise<void>;
  listCheckIns(elderId: string, sinceDate?: string): Promise<CheckIn[]>;

  // calls
  putCall(c: Call): Promise<void>;
  getCall(elderId: string, callId: string): Promise<Call | undefined>;
  listCalls(elderId: string): Promise<Call[]>;
  getCallByConversation(conversationId: string): Promise<Call | undefined>;

  // transcripts (redacted, purged after TRANSCRIPT_RETENTION_HOURS)
  putTurns(turns: Turn[]): Promise<void>;
  listTurns(callId: string): Promise<Turn[]>;
  purgeTurns(nowIso: string): Promise<number>;

  // consent, reminders, family calls, nudges
  putConsent(c: Consent): Promise<void>;
  getLatestConsent(elderId: string): Promise<Consent | undefined>;
  putReminder(r: Reminder): Promise<void>;
  listReminders(elderId: string): Promise<Reminder[]>;
  putFamilyCall(f: FamilyCall): Promise<void>;
  listFamilyCalls(elderId: string, sinceIso?: string): Promise<FamilyCall[]>;
  putNudge(n: Nudge): Promise<void>;
  putDigest(d: Digest): Promise<void>;
  listDigests(elderId: string): Promise<Digest[]>;
  putAppointment(a: Appointment): Promise<void>;
  getAppointment(elderId: string, appointmentId: string): Promise<Appointment | undefined>;
  listAppointments(elderId: string): Promise<Appointment[]>;
  listNudges(elderId: string): Promise<Nudge[]>;
  putVital(v: Vital): Promise<void>;
  listVitals(elderId: string, sinceDate?: string): Promise<Vital[]>;
  putNeed(n: Need): Promise<void>;
  getNeed(elderId: string, needId: string): Promise<Need | undefined>;
  listNeeds(elderId: string): Promise<Need[]>;
  putOccasion(o: Occasion): Promise<void>;
  listOccasions(familyId: string): Promise<Occasion[]>;
  deleteOccasion(familyId: string, occasionId: string): Promise<void>;
  // life stories + mind gym
  putStory(s: Story): Promise<void>;
  listStories(elderId: string): Promise<Story[]>;
  putStoryAsk(a: StoryAsk): Promise<void>;
  listStoryAsks(elderId: string): Promise<StoryAsk[]>;
  putGame(g: GameResult): Promise<void>;
  listGames(elderId: string, sinceDate?: string): Promise<GameResult[]>;
  // errands: her saved shops and the calls KaiseHo makes to them
  putVendor(v: Vendor): Promise<void>;
  getVendor(familyId: string, vendorId: string): Promise<Vendor | undefined>;
  listVendors(familyId: string): Promise<Vendor[]>;
  deleteVendor(familyId: string, vendorId: string): Promise<void>;
  putErrand(e: Errand): Promise<void>;
  getErrand(elderId: string, errandId: string): Promise<Errand | undefined>;
  listErrands(elderId: string): Promise<Errand[]>;
  getErrandByConversation(conversationId: string): Promise<Errand | undefined>;
  // automations (docs/n8n.md): switches, day advisories, bills, family plans, Sunday briefs
  putAutomation(a: Automation): Promise<void>;
  getAutomation(familyId: string, automationId: string): Promise<Automation | undefined>;
  listAutomations(familyId: string): Promise<Automation[]>;
  putAdvisory(a: DayAdvisory): Promise<void>;
  getAdvisory(elderId: string, date: string): Promise<DayAdvisory | undefined>;
  listAdvisories(elderId: string): Promise<DayAdvisory[]>;
  putBill(b: Bill): Promise<void>;
  getBill(elderId: string, billId: string): Promise<Bill | undefined>;
  listBills(elderId: string): Promise<Bill[]>;
  putPlan(p: FamilyPlan): Promise<void>;
  listPlans(familyId: string): Promise<FamilyPlan[]>;
  deletePlan(familyId: string, planId: string): Promise<void>;
  putBrief(b: FamilyBrief): Promise<void>;
  listBriefs(elderId: string): Promise<FamilyBrief[]>;
  // family line, household, care plus
  putBridge(b: Bridge): Promise<void>;
  getBridge(bridgeId: string): Promise<Bridge | undefined>;
  listBridges(elderId: string): Promise<Bridge[]>;
  putService(s: HouseholdService): Promise<void>;
  listServices(elderId: string): Promise<HouseholdService[]>;
  putServiceLog(l: ServiceLog): Promise<void>;
  listServiceLogs(elderId: string, sinceDate?: string): Promise<ServiceLog[]>;
  putHisaabPayment(p: HisaabPayment): Promise<void>;
  listHisaabPayments(elderId: string): Promise<HisaabPayment[]>;
  putLabTest(t: LabTest): Promise<void>;
  listLabTests(elderId: string): Promise<LabTest[]>;
  putFastDay(f: FastDay): Promise<void>;
  listFastDays(elderId: string): Promise<FastDay[]>;
  putHealthCheck(h: HealthCheck): Promise<void>;
  listHealthChecks(elderId: string): Promise<HealthCheck[]>;
  // smartwatch days (Health Connect via the Life Dashboard webhook)
  putWatchDay(d: WatchDay): Promise<void>;
  getWatchDay(elderId: string, date: string): Promise<WatchDay | undefined>;
  listWatchDays(elderId: string, sinceDate?: string): Promise<WatchDay[]>;

  // memories
  putMemory(m: Memory): Promise<void>;
  getMemory(elderId: string, memoryId: string): Promise<Memory | undefined>;
  listMemories(elderId: string): Promise<Memory[]>;

  // alerts
  putAlert(a: Alert): Promise<void>;
  getAlert(alertId: string): Promise<Alert | undefined>;
  listAlerts(familyId: string): Promise<Alert[]>;

  // messages
  putMessage(m: Message): Promise<void>;
  getMessage(elderId: string, messageId: string): Promise<Message | undefined>;
  listMessages(elderId: string): Promise<Message[]>;

  // audit
  putAudit(a: Audit): Promise<void>;
  listAudit(elderId: string): Promise<Audit[]>;

  /** Wipes every table for a family (privacy: "Delete all data"). */
  deleteFamilyData(familyId: string): Promise<void>;
  /** Demo only. */
  clearAll(): Promise<void>;
}

let repo: Repo | undefined;
/** Tests: swap the implementation. */
export function setRepo(r: Repo): void { repo = r; }
export function getRepo(): Repo {
  if (!repo) {
    repo = env.DATA_STORE === "dynamo" ? new DynamoRepo()
      : env.DATA_STORE === "sqlite" ? new SqliteRepo(env.DB_PATH ?? `${env.DATA_DIR}/kaiseho.db`)
      : new MemoryRepo();
  }
  return repo;
}
