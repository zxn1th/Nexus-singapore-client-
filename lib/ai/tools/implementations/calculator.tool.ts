import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";
import { evaluateSafeMath } from "../safe-math";

export const calculatorInputSchema = z.object({
  expression: z
    .string()
    .describe("Mathematical expression to evaluate, e.g. '(1500 * 0.08) + 250' or 'sqrt(144) + 12'."),
});

export type CalculatorInput = z.infer<typeof calculatorInputSchema>;

export const calculatorTool: NexusTool<CalculatorInput> = {
  key: "calculator",
  name: "Safe Calculator",
  description: "Performs accurate, safe mathematical calculations deterministically without eval or shell execution.",
  inputSchema: calculatorInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],

  async execute(_context: NexusToolContext, input: CalculatorInput) {
    try {
      const result = evaluateSafeMath(input.expression);
      return {
        expression: input.expression,
        result,
        success: true,
      };
    } catch (err: any) {
      return {
        expression: input.expression,
        error: err.message || "Failed to evaluate mathematical expression.",
        success: false,
      };
    }
  },
};
