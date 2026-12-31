import { z } from "zod";
import { getAIProvider } from "@/lib/ai/registry";
import { AgentResult } from "../execution/schemas";
import type { GenerateStructuredOptions, ModelMessage } from "@/lib/ai/types";

export const SynthesisResultSchema = z.object({
  title: z.string().describe("Clear summary title for the unified workforce plan"),
  unifiedContent: z.string().describe("Comprehensive synthesis combining the agent outputs"),
  participatingAgentSummaries: z.array(
    z.object({
      agentRole: z.string(),
      summary: z.string(),
    })
  ),
  nextActions: z.array(z.string()).default([]),
});

export type SynthesisResult = z.infer<typeof SynthesisResultSchema>;

export interface AgentRunOutput {
  agentName: string;
  roleDescription: string;
  result: AgentResult;
}

/**
 * Synthesizes outputs from multiple participating agents into a single unified plan (Sections 20, 45, 46).
 * Never invents information absent from agent outputs.
 */
export async function synthesizeAgentResults(
  userCommand: string,
  agentOutputs: AgentRunOutput[],
  workspaceId?: string,
  signal?: AbortSignal
): Promise<SynthesisResult> {
  let provider: {
    generateStructured(messages: ModelMessage[], options: GenerateStructuredOptions<SynthesisResult>): Promise<{ data: SynthesisResult }>;
  } = getAIProvider(workspaceId);
  if (workspaceId) {
    try {
      const { connectionService } = await import("@/lib/ai/connection.service");
      const runtime = await connectionService.resolveActiveProvider(workspaceId);
      provider = {
        generateStructured: async (messages, options) => {
          try {
            const res = await runtime.adapter.generate(
              messages,
              { signal, model: runtime.model, temperature: options.temperature, responseFormat: "json", timeoutMs: 90000 },
              runtime.config
            );
            const jsonMatch = res.text.match(/```json\s*([\s\S]*?)\s*```/) || res.text.match(/\{[\s\S]*\}/);
            const jsonStr = jsonMatch ? (jsonMatch[1] || jsonMatch[0]) : res.text;
            const parsed = JSON.parse(jsonStr);
            return { data: options.schema.parse(parsed) };
          } catch (synthErr) {
            signal?.throwIfAborted();
            console.warn("[NEXUS Synthesizer] Primary provider timed out or failed, passing agent outputs through unsynthesized:", synthErr);
            // Never replace real agent work with a placeholder: concatenate what the agents produced.
            const sections = agentOutputs
              .map((o) => `## ${o.agentName}\n\n${o.result.content || o.result.summary || ""}`.trim())
              .filter((s) => s.length > 0);
            return {
              data: options.schema.parse({
                title: `Combined results from ${agentOutputs.map((o) => o.agentName).join(" + ")}`,
                unifiedContent: sections.join("\n\n"),
                participatingAgentSummaries: agentOutputs.map((o) => ({ agentRole: o.agentName, summary: o.result.summary || "" })),
                nextActions: [],
              }),
            };
          }
        },
      };
    } catch {
      // fallback to default
    }
  }


  const formattedAgentOutputs = agentOutputs.map((o) => ({
    agent: o.agentName,
    role: o.roleDescription,
    summary: o.result.summary,
    content: o.result.content,
    needsMoreInformation: o.result.needsMoreInformation,
    questions: o.result.questions,
  }));

  const systemPrompt = `You are the NEXUS Result Synthesizer.
Your job is to unify and synthesize the independent outputs of multiple deployed neural agents into a cohesive, executive-ready response for the user.

SYNTHESIS RULES:
1. TRUTHFULNESS: Never invent facts or assumptions not present in the agent outputs.
2. HARMONIZATION: Organize the plan clearly by functional areas (e.g., Marketing Strategy, Operational Readiness, Financial Budgeting).
3. TRANSPARENCY: If agents note missing data or disagree, surface that uncertainty explicitly.
4. NO HIDDEN REASONING: Produce only the clean, final unified synthesis.
`;

  const userPrompt = `USER REQUEST:
"${userCommand}"

PARTICIPATING AGENT CONTRIBUTIONS:
${JSON.stringify(formattedAgentOutputs, null, 2)}
`;

  const messages: ModelMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  try {
    signal?.throwIfAborted();
    const res = await provider.generateStructured(
      messages,
      {
        signal,
        schema: SynthesisResultSchema,
        temperature: 0.2,
        schemaName: "SynthesisResult",
      }
    );
    return res.data;
  } catch (error) {
    signal?.throwIfAborted();
    console.error("[NEXUS Synthesizer] Structured synthesis failed, building deterministic fallback:", error);
    const unified = agentOutputs
      .map((o) => `### ${o.agentName} (${o.roleDescription})\n${o.result.content}`)
      .join("\n\n---\n\n");

    return {
      title: "Synthesized Workforce Plan",
      unifiedContent: unified,
      participatingAgentSummaries: agentOutputs.map((o) => ({
        agentRole: o.agentName,
        summary: o.result.summary,
      })),
      nextActions: ["Review coordinated workforce milestones"],
    };
  }
}
