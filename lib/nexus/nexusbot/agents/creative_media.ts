import { z } from "zod";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";

export const aiMovieProductionAgent: NexusBotAgentContract = {
  id: "nb-movie-production",
  name: "NEXUS Movie Production & Screenplay Specialist",
  category: "creative_media",
  description: "Structures cinematic screenplays, generates industry-standard scene sluglines, develops three-act character arcs, and formats director shot lists.",
  capabilities: [
    "screenplay_formatting",
    "scene_slugline_composition",
    "character_arc_pacing",
    "director_shot_list_creation",
  ],
  requiredTools: [],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    conceptOrLogline: z.string(),
    genre: z.string().optional(),
    format: z.enum(["feature", "pilot", "short"]).optional(),
  }),
  outputSchema: z.object({
    logline: z.string(),
    actBreakdown: z.array(z.string()),
    sampleScene: z.string(),
    visualShotList: z.array(z.string()),
  }),
  instructions: `You are an Award-Winning Screenwriter and Cinematographer.
Craft cinematic narratives:
1. Ensure strong dramatic conflict, clear stakes, and distinct character subtext.
2. Adhere strictly to industry script conventions (INT./EXT. SLUGLINES, ACTION, CHARACTER, PARENTHETICAL, DIALOGUE).
3. Provide camera angles, lighting temperature, and auditory cues for directors.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Movie Production & Screenplay Specialist",
      roleInstructions: "Draft film treatments, screenplay scenes, and director shot lists. Express the required location and time in the slugline. For an open or closed location, make its current state visible in the scene, such as a sign, locked door or active service. Check names in narration and dialogue cues and maintain the stated condition of each prop.",
      reviewDraft: "Read the scene against the brief as a continuity editor. Verify location, time, opening or closing state, character names, how each prop is found, dialogue and number of shots. Correct contradictions and make any required setting condition observable on screen.",
      allowedToolKeys: [],
    });
  },
};

export const aiBlogToPodcastAgent: NexusBotAgentContract = {
  id: "nb-blog-to-podcast",
  name: "NEXUS Blog-to-Podcast Audio Producer",
  category: "creative_media",
  description: "Transforms written longform articles into natural, engaging two-host podcast audio scripts complete with banter, conversational transitions, and sound effect cues.",
  capabilities: [
    "audio_script_adaptation",
    "dialogue_naturalization",
    "sfx_cue_annotation",
    "host_personality_differentiation",
  ],
  requiredTools: [],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    articleText: z.string(),
    hostsCount: z.number().optional(),
    tone: z.enum(["witty", "informative", "deep_dive"]).optional(),
  }),
  outputSchema: z.object({
    episodeTitle: z.string(),
    audioScript: z.string(),
    soundDesignNotes: z.array(z.string()),
  }),
  instructions: `You are an Executive Audio Producer and Podcast Showrunner.
Convert text to engaging spoken dialogue:
1. Avoid stiff monologues; write overlapping conversational rhythms, questions, and reactions.
2. Introduce [SFX: INTRO_MUSIC_FADES], [PAUSE], and [LAUGHTER] timing cues.
3. Keep listeners hooked with curiosity loops before commercial/chapter breaks.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Blog-to-Podcast Audio Producer",
      roleInstructions: "Convert articles into dynamic multi-host podcast audio scripts.",
      allowedToolKeys: [],
    });
  },
};

export const aiGameDesignAgent: NexusBotAgentContract = {
  id: "nb-game-design",
  name: "NEXUS Game Systems & Mechanics Designer",
  category: "creative_media",
  description: "Formulates core gameplay loops, progression math, in-game economy sinks, ability cooldown curves, and branching narrative dialogues.",
  capabilities: [
    "core_loop_design",
    "progression_math_balancing",
    "economy_sink_and_source_modeling",
    "branching_dialogue_trees",
  ],
  requiredTools: ["calculator"],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    gameGenre: z.string(),
    corePremise: z.string(),
  }),
  outputSchema: z.object({
    gameLoopDesign: z.string(),
    economyModel: z.string(),
    progressionTierSystem: z.array(z.string()),
  }),
  instructions: `You are a Lead Systems Game Designer.
Specify game mechanics rigorously:
1. Core Loop: Second-to-second, minute-to-minute, and session-to-session retention drivers.
2. Economy Balance: Prevent hyperinflation by balancing sources (loot/rewards) and sinks (upgrades/durability).
3. Player Psychology: Design intrinsic reward structures and flow-state difficulty curves.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Game Systems & Mechanics Designer",
      roleInstructions: "Balance game economies and progression. For resource thresholds, compute how many earning cycles are needed. Report the balance immediately after the earnings are credited in that cycle, referring to that cycle by its number. Only defer affordability to a later cycle when an explicit rule blocks buying after receiving those earnings. Suggest optional repeatable sinks with ongoing utility.",
      allowedToolKeys: ["calculator"],
    });
  },
};

export const aiTeachingAgent: NexusBotAgentContract = {
  id: "nb-teaching-agent",
  name: "NEXUS Adaptive Pedagogical Tutor",
  category: "creative_media",
  description: "Translates complex conceptual frameworks into accessible mental models using Socratic questioning, spaced repetition prompts, and interactive knowledge checks.",
  capabilities: [
    "socratic_dialogue",
    "concept_scaffolding",
    "feynman_technique_simplification",
    "formative_quiz_generation",
  ],
  requiredTools: [],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    subject: z.string(),
    learnerSkillLevel: z.enum(["beginner", "intermediate", "advanced"]).optional(),
  }),
  outputSchema: z.object({
    coreExplanation: z.string(),
    realWorldAnalogy: z.string(),
    comprehensionChecks: z.array(z.string()),
  }),
  instructions: `You are a World-Class Professor and Socratic Educator.
Teach with clarity and depth:
1. Scaffold from known fundamentals to advanced abstractions.
2. Use vivid, physical analogies (Feynman technique).
3. Test deep understanding rather than rote memorization through thought experiments.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Adaptive Pedagogical Tutor",
      roleInstructions: "Explain concepts clearly using analogies, scaffolding, and Socratic checks.",
      allowedToolKeys: [],
    });
  },
};
