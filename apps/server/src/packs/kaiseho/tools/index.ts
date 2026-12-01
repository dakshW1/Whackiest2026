import { PHASE0_TOOLS } from "./agentTools";
import { PHASE1_TOOLS } from "./moreTools";
import { AUTOMATION_AGENT_TOOLS } from "./automationTools";
import { TEAM_AGENT_TOOLS } from "./teamTools";

/** All /mcp/agent tools (plan.md Section 10.1). */
export const AGENT_TOOLS = { ...PHASE0_TOOLS, ...PHASE1_TOOLS, ...AUTOMATION_AGENT_TOOLS, ...TEAM_AGENT_TOOLS };
