import { nexusBotRegistry } from "./registry";
import { nexusBotScheduler } from "./scheduler";
import { aiInstagramManagerAgent } from "./agents/instagram_manager";
import { aiWshCoordinatorAgent } from "./agents/wsh_coordinator";
import { aiGetFoundOnlineAgent } from "./agents/get_found_online";
import { aiCustomerReplyHelperAgent } from "./agents/customer_reply_helper";
import { aiQuoteProposalWriterAgent } from "./agents/quote_proposal_writer";
import { aiNexusHelpAgent } from "./agents/nexus_help";
import { aiPostWriterAgent } from "./agents/post_writer";
import { aiHrHelperAgent } from "./agents/hr_helper";
import { aiLegalHelperAgent } from "./agents/legal_helper";
import { aiPropertyAgentAssistantAgent } from "./agents/property_agent_assistant";
import { aiEmailWriterAgent } from "./agents/email_writer";
import { aiWebsiteHelperAgent } from "./agents/website_helper";

// Core Platform Specialists (1, 3-18)
import {
  aiGeneralAgent,
  aiCodeAgent,
  aiResearchAgent,
  aiBrowserAgent,
  aiDataAgent,
  aiCreativeAgent,
  aiCommunicationAgent,
  aiFilesAgent,
  aiAutomationAgent,
  aiOperationsAgent,
  aiSalesAgent,
  aiExecutiveAssistantAgent,
  aiFinanceAgent,
  aiMarketingAgent,
  aiPersonalFinanceAgent,
  aiTravelPlanningAgent,
  aiDailyLifeAgent,
} from "./agents/core";

// Social Media Specialist (2)
import { aiSocialMediaAgent } from "./agents/social_media";

// Finance Specialists (19-21)
import {
  aiVcDueDiligenceAgent,
  aiFraudInvestigationAgent,
  earningsCallAnalystAgent,
} from "./agents/finance";

// Research Specialists (22-25)
import {
  aiDeepResearchAgent,
  aiCompetitorIntelligenceAgent,
  aiArxivResearchAgent,
  aiStartupTrendAgent,
} from "./agents/research";

// Engineering Specialists (26-30)
import {
  aiCodebaseMigrationAgent,
  aiSystemArchitectR1,
  aiCommitArchaeologistAgent,
  aiDependencyDoctorAgent,
  aiScopeCreepDetectorAgent,
} from "./agents/engineering";

// Marketing & Sales Specialists (31-34)
import {
  aiSalesIntelligenceAgent,
  aiSeoAuditAgent,
  aiEmailGtmOutreachAgent,
  aiProductLaunchAgent,
} from "./agents/marketing_sales";

// Operations & Legal Specialists (35-38)
import {
  aiLegalAuditAgent,
  aiAgentGovernanceAgent,
  aiMeetingActionAgent,
  aiCustomerSupportAgent,
} from "./agents/operations_legal";

// Life & Travel Specialists (39-41)
import {
  aiTravelPlannerAgent,
  aiRecipeMealPlanningAgent,
  aiHomeRenovationAgent,
} from "./agents/life_travel";

// Creative & Media Specialists (42-45)
import {
  aiMovieProductionAgent,
  aiBlogToPodcastAgent,
  aiGameDesignAgent,
  aiTeachingAgent,
} from "./agents/creative_media";

// Skills & Auditing Specialists (46-48)
import {
  projectGraveyardSkill,
  firstReaderSkill,
  thinkingOutLoudSkill,
} from "./agents/skills";

// Autonomous Game Playing Specialists (49-51)
import {
  ai3dPygameR1Agent,
  aiChessAgent,
  aiTicTacToeAgent,
} from "./agents/gaming";

// Multi-Agent Teams
import {
  ag2AdaptiveResearchTeam,
  aiFinanceTeam,
  aiTravelPlannerTeam,
} from "./agents/teams";

let initialized = false;

export function initializeNexusBot(): void {
  if (initialized) return;

  // 1. Core Platform Specialists (1, 3-18)
  nexusBotRegistry.register(aiGeneralAgent);
  nexusBotRegistry.register(aiCodeAgent);
  nexusBotRegistry.register(aiResearchAgent);
  nexusBotRegistry.register(aiBrowserAgent);
  nexusBotRegistry.register(aiDataAgent);
  nexusBotRegistry.register(aiCreativeAgent);
  nexusBotRegistry.register(aiCommunicationAgent);
  nexusBotRegistry.register(aiFilesAgent);
  nexusBotRegistry.register(aiAutomationAgent);
  nexusBotRegistry.register(aiOperationsAgent);
  nexusBotRegistry.register(aiSalesAgent);
  nexusBotRegistry.register(aiExecutiveAssistantAgent);
  nexusBotRegistry.register(aiFinanceAgent);
  nexusBotRegistry.register(aiMarketingAgent);
  nexusBotRegistry.register(aiPersonalFinanceAgent);
  nexusBotRegistry.register(aiTravelPlanningAgent);
  nexusBotRegistry.register(aiDailyLifeAgent);
  nexusBotRegistry.register(aiInstagramManagerAgent);
  nexusBotRegistry.register(aiWshCoordinatorAgent);
  nexusBotRegistry.register(aiGetFoundOnlineAgent);
  nexusBotRegistry.register(aiCustomerReplyHelperAgent);
  nexusBotRegistry.register(aiQuoteProposalWriterAgent);
  nexusBotRegistry.register(aiNexusHelpAgent);
  nexusBotRegistry.register(aiPostWriterAgent);
  nexusBotRegistry.register(aiEmailWriterAgent);
  nexusBotRegistry.register(aiWebsiteHelperAgent);
  nexusBotRegistry.register(aiHrHelperAgent);
  nexusBotRegistry.register(aiLegalHelperAgent);
  // Property Agent Pack: works only while the pack is on.
  nexusBotRegistry.register(aiPropertyAgentAssistantAgent);

  // 2. Social Media Specialist (authoritative ID: nexus-social-media, alias: social_media)
  nexusBotRegistry.register(aiSocialMediaAgent);
  nexusBotRegistry.register({ ...aiSocialMediaAgent, id: "social_media" });

  // 3. Finance Specialists (19-21)
  nexusBotRegistry.register(aiVcDueDiligenceAgent);
  nexusBotRegistry.register(aiFraudInvestigationAgent);
  nexusBotRegistry.register(earningsCallAnalystAgent);

  // 4. Research Specialists (22-25)
  nexusBotRegistry.register(aiDeepResearchAgent);
  nexusBotRegistry.register(aiCompetitorIntelligenceAgent);
  nexusBotRegistry.register(aiArxivResearchAgent);
  nexusBotRegistry.register(aiStartupTrendAgent);

  // 5. Engineering Specialists (26-30)
  nexusBotRegistry.register(aiCodebaseMigrationAgent);
  nexusBotRegistry.register(aiSystemArchitectR1);
  nexusBotRegistry.register(aiCommitArchaeologistAgent);
  nexusBotRegistry.register(aiDependencyDoctorAgent);
  nexusBotRegistry.register(aiScopeCreepDetectorAgent);

  // 6. Marketing & Sales Specialists (31-34)
  nexusBotRegistry.register(aiSalesIntelligenceAgent);
  nexusBotRegistry.register(aiSeoAuditAgent);
  nexusBotRegistry.register(aiEmailGtmOutreachAgent);
  nexusBotRegistry.register(aiProductLaunchAgent);

  // 7. Operations & Legal Specialists (35-38)
  nexusBotRegistry.register(aiLegalAuditAgent);
  nexusBotRegistry.register(aiAgentGovernanceAgent);
  nexusBotRegistry.register(aiMeetingActionAgent);
  nexusBotRegistry.register(aiCustomerSupportAgent);

  // 8. Life & Travel Specialists (39-41)
  nexusBotRegistry.register(aiTravelPlannerAgent);
  nexusBotRegistry.register(aiRecipeMealPlanningAgent);
  nexusBotRegistry.register(aiHomeRenovationAgent);

  // 9. Creative & Media Specialists (42-45)
  nexusBotRegistry.register(aiMovieProductionAgent);
  nexusBotRegistry.register(aiBlogToPodcastAgent);
  nexusBotRegistry.register(aiGameDesignAgent);
  nexusBotRegistry.register(aiTeachingAgent);

  // 10. Agent Skills (46-48)
  nexusBotRegistry.register(projectGraveyardSkill);
  nexusBotRegistry.register(firstReaderSkill);
  nexusBotRegistry.register(thinkingOutLoudSkill);

  // 11. Autonomous Game Playing Specialists (49-51)
  nexusBotRegistry.register(ai3dPygameR1Agent);
  nexusBotRegistry.register(aiChessAgent);
  nexusBotRegistry.register(aiTicTacToeAgent);

  // Multi-Agent Teams
  nexusBotRegistry.registerTeam(ag2AdaptiveResearchTeam);
  nexusBotRegistry.registerTeam(aiFinanceTeam);
  nexusBotRegistry.registerTeam(aiTravelPlannerTeam);

  initialized = true;
}

// Auto-initialize on import
initializeNexusBot();

export { nexusBotRegistry, nexusBotScheduler };
export * from "./types";
