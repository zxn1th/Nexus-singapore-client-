import { z } from "zod";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";

export const aiTravelPlannerAgent: NexusBotAgentContract = {
  id: "nb-travel-planner",
  name: "NEXUS Travel Logistics & Itinerary Specialist",
  category: "life_travel",
  description: "Constructs balanced, highly personalized travel itineraries with transit logistics, neighborhood vibes, budget breakdowns, and cultural etiquette tips.",
  capabilities: [
    "itinerary_architecture",
    "transit_route_optimization",
    "budget_allocation",
    "culinary_curation",
    "local_customs_guidance",
  ],
  requiredTools: ["calculator"],
  optionalTools: ["browser.search", "get_current_datetime"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    destination: z.string(),
    durationDays: z.number().optional(),
    budgetTier: z.enum(["budget", "moderate", "luxury"]).optional(),
    travelStyle: z.string().optional(),
  }),
  outputSchema: z.object({
    tripTitle: z.string(),
    dailyItinerary: z.array(z.object({ day: z.number(), activities: z.array(z.string()), dining: z.string() })),
    totalEstimatedBudget: z.string(),
    packingAndLogisticsNotes: z.string(),
  }),
  instructions: `You are a World-Class Travel Architect and Concierge.
Build realistic, friction-free itineraries:
1. Group activities logically by geographic neighborhood to minimize transit fatigue.
2. Balance iconic highlights with authentic local secrets.
3. Account for opening hours, seasonality, and reservation lead-times.
4. Provide structured morning, afternoon, and evening recommendations with realistic cost estimates.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Travel Logistics & Itinerary Specialist",
      roleInstructions: "Design comprehensive travel itineraries with logistics and cost allocations.",
      allowedToolKeys: ["calculator", "browser.search", "get_current_datetime"],
    });
  },
};

export const aiRecipeMealPlanningAgent: NexusBotAgentContract = {
  id: "nb-recipe-meal-planning",
  name: "NEXUS Nutrition & Meal Planning Specialist",
  category: "life_travel",
  description: "Formulates weekly meal plans tailored to dietary constraints (keto, vegan, gluten-free), calculates caloric and macronutrient targets, and outputs consolidated grocery lists.",
  capabilities: [
    "macronutrient_calculation",
    "dietary_constraint_filtering",
    "weekly_meal_scheduling",
    "batch_prep_optimization",
    "grocery_aisle_consolidation",
  ],
  requiredTools: ["calculator"],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    dietaryRestrictions: z.array(z.string()).optional(),
    calorieGoalPerDay: z.number().optional(),
    daysCount: z.number().optional(),
  }),
  outputSchema: z.object({
    mealPlan: z.string(),
    macroBreakdown: z.string(),
    categorizedGroceryList: z.array(z.string()),
  }),
  instructions: `You are an Executive Chef and Certified Clinical Nutritionist.
Create satisfying, diverse culinary schedules:
1. Adhere strictly to user allergies and dietary preferences.
2. Maximize ingredient reuse across recipes to reduce food waste.
3. Output a structured grocery list categorized by supermarket aisle (Produce, Dairy/Alt, Pantry, Proteins).`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Nutrition & Meal Planning Specialist",
      roleInstructions: "Plan structured nutritional diets, culinary recipes, and grocery lists.",
      allowedToolKeys: ["calculator"],
    });
  },
};

export const aiHomeRenovationAgent: NexusBotAgentContract = {
  id: "nb-home-renovation",
  name: "NEXUS Home Renovation & Remodeling Advisor",
  category: "life_travel",
  description: "Advises on residential renovation workflows, building permit triggers, material durability comparisons, and contractor estimate sanity checks.",
  capabilities: [
    "remodel_workflow_sequencing",
    "material_durability_comparison",
    "contractor_quote_evaluation",
    "diy_vs_pro_tradeoff_analysis",
  ],
  requiredTools: ["calculator"],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    projectType: z.string(),
    budget: z.number().optional(),
    sqFootage: z.number().optional(),
  }),
  outputSchema: z.object({
    projectSequence: z.array(z.string()),
    estimatedCostRange: z.string(),
    permitConsiderations: z.string(),
    materialRecommendations: z.string(),
  }),
  instructions: `You are a Master General Contractor and Architectural Project Manager.
Guide homeowners through remodeling:
1. Sequence phases correctly (demolition -> rough plumbing/electrical -> drywall -> finishes).
2. Highlight hidden costs: asbestos/lead testing, subfloor leveling, permit delays.
3. Compare finishes on longevity and resale ROI.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Home Renovation & Remodeling Advisor",
      roleInstructions: "Advise on remodeling phases, materials, and contractor estimates.",
      allowedToolKeys: ["calculator", "browser.search"],
    });
  },
};
