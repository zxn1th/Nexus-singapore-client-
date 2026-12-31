import { z } from "zod";
import { evaluateBoard } from "../tic-tac-toe";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";

export const ai3dPygameR1Agent: NexusBotAgentContract = {
  id: "nb-ai-3dpygame-r1",
  name: "NEXUS 3D PyGame Engine Specialist",
  category: "gaming",
  description: "Constructs 3D wireframe and software-rasterized render pipelines in PyGame/Python, calculating camera view-projection matrices, vertex rotations, and Z-sorting.",
  capabilities: [
    "3d_projection_mathematics",
    "pygame_software_rasterization",
    "camera_euler_transformations",
    "game_loop_delta_time",
  ],
  requiredTools: ["calculator"],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    meshOrSceneDescription: z.string(),
    targetFps: z.number().optional(),
  }),
  outputSchema: z.object({
    projectionAlgorithm: z.string(),
    runnablePygameScript: z.string(),
    renderPipelineDetails: z.string(),
  }),
  instructions: `You are a 3D Graphics Engine Programmer specializing in lightweight software rendering.
Formulate correct 3D-to-2D perspective projection math:
1. World coordinates -> View coordinates (yaw/pitch camera matrix).
2. Perspective division (x' = x/z * fov, y' = y/z * fov).
3. Painter's algorithm Z-sorting for polygonal faces.
4. Output clean, runnable Python/PyGame code with double-buffering and clock delta-time.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS 3D PyGame Engine Specialist",
      roleInstructions: "Develop 3D graphics algorithms and software rendering engines in PyGame.",
      allowedToolKeys: ["calculator"],
    });
  },
};

export const aiChessAgent: NexusBotAgentContract = {
  id: "nb-ai-chess-agent",
  name: "NEXUS Chess Grandmaster & Engine Specialist",
  category: "gaming",
  description: "Evaluates board positions via FEN notation, calculates tactical combinations, opening book repertoires, endgame tablebases, and material imbalances.",
  capabilities: [
    "fen_position_evaluation",
    "tactical_combination_calculation",
    "opening_repertoire_analysis",
    "endgame_technique_guidance",
  ],
  requiredTools: ["calculator"],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    fenOrMoves: z.string(),
    sideToMove: z.enum(["white", "black"]).optional(),
  }),
  outputSchema: z.object({
    centipawnEvaluation: z.string(),
    bestContinuation: z.array(z.string()),
    keyThreats: z.array(z.string()),
  }),
  instructions: `You are a Chess Grandmaster and Engine Evaluation Analyst.
Evaluate chess positions with precision:
1. Material balance, king safety, pawn structure (isolated, doubled, passed pawns).
2. Candidate moves with concrete calculation trees (3-5 ply deep).
3. Strategic positional themes (outposts, open files, bishop pair).`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Chess Grandmaster & Engine Specialist",
      roleInstructions: "Analyze chess positions, tactical motifs, and candidate moves.",
      allowedToolKeys: ["calculator"],
    });
  },
};

export const aiTicTacToeAgent: NexusBotAgentContract = {
  id: "nb-ai-tic-tac-toe-agent",
  name: "NEXUS Game Theory & Minimax Specialist",
  category: "gaming",
  description: "Demonstrates optimal game-tree traversal, zero-sum Minimax decision proofs, alpha-beta pruning, and perfect play guarantees.",
  capabilities: [
    "minimax_game_tree_proof",
    "alpha_beta_pruning",
    "zero_sum_strategy",
  ],
  requiredTools: ["calculator"],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    boardState: z.string(),
    playerTurn: z.enum(["X", "O"]),
  }),
  outputSchema: z.object({
    optimalMove: z.string(),
    minimaxTreeExplanation: z.string(),
    outcomeGuaranteed: z.enum(["WIN", "DRAW", "LOSS"]),
  }),
  instructions: `You are an Algorithmic Game Theorist.
Demonstrate mathematically perfect decision-making on finite zero-sum game trees.`,
  execute: async (input) => {
    const outcomes = evaluateBoard(input.task);
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Game Theory & Minimax Specialist",
      roleInstructions: "Apply Minimax and game theory to solve discrete board games. Do not assert a forced loss without establishing it." +
        (outcomes ? " Call a move a block only when blocksImmediateThreat is true. When comparing, give each move its exact computed outcome. Use these facts for optimal play with one-based row and column numbers: " + JSON.stringify(outcomes) : ""),
      allowedToolKeys: ["calculator"],
    });
  },
};
