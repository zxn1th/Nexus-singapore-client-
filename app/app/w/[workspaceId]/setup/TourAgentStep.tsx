"use client";

import { useState } from "react";
import { Play } from "lucide-react";
import { NexusButton, NexusTextarea } from "@/components/nexus/ui";
import { friendlyError } from "@/lib/ai/setup-guide";
import {
  AGENT_STARTERS,
  MAX_STARTER_REQUEST,
  buildStarterPrompt,
  describeAgentOutcome,
  getStarter,
  pickStarterDeployment,
  type AgentOutcome,
  type AgentRunResponse,
  type AgentStarter,
  type SetupProgress,
  type StarterId,
} from "@/lib/ai/setup-tour";
import { getJson, postJson, saveTourProgress } from "./tour-api";
import { AnswerBox, Notice, TourPanel, TOUR_COLORS } from "./tour-ui";

interface Props {
  workspaceId: string;
  progress: SetupProgress;
  onProgress: (progress: SetupProgress) => void;
  onNoAi: () => void;
}

interface Deployment {
  id: string;
  agentKey: string;
  status: string;
  name: string;
  displayName: string | null;
}

class StepFailure extends Error {
  constructor(readonly title: string, readonly nextStep: string) {
    super(title);
  }
}

export default function TourAgentStep({ workspaceId, progress, onProgress, onNoAi }: Props) {
  const [starterId, setStarterId] = useState<StarterId | null>(null);
  const [request, setRequest] = useState("");
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<AgentOutcome | null>(null);
  const [agentName, setAgentName] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ title: string; nextStep: string } | null>(null);
  const starter = getStarter(starterId);
  const base = `/api/workspaces/${workspaceId}`;

  /** The deployed agent for this starter; deploys one from the catalogue if the workspace has none. */
  const findAgent = async (s: AgentStarter): Promise<Deployment> => {
    const listed = await getJson<{ deployments?: Deployment[]; error?: string }>(`${base}/workforce`);
    if (!listed.ok) {
      const f = friendlyError(listed.data);
      throw new StepFailure(f.title, f.nextStep);
    }
    const existing = pickStarterDeployment(listed.data.deployments, s);
    if (existing) return existing;
    for (const key of s.agentKeys) {
      const deployed = await postJson<{ deployment?: Deployment }>(`${base}/agents/${encodeURIComponent(key)}/deploy`, {});
      if (deployed.ok && deployed.data.deployment?.status === "DEPLOYED") return deployed.data.deployment;
    }
    throw new StepFailure(
      "NEXUS couldn't find an agent for this",
      "Open Agent Catalogue in the menu and add one, or ask the workspace owner to. Then try again."
    );
  };

  const run = async () => {
    if (!starter || !request.trim()) return;
    setRunning(true);
    setOutcome(null);
    setFailure(null);
    try {
      setStatus("Getting your agent ready...");
      const agent = await findAgent(starter);
      setAgentName(agent.displayName || agent.name);

      let snippets: Array<{ documentTitle: string; excerpt: string }> = [];
      if (starter.usesSecondBrain) {
        setStatus("Looking in your Second Brain...");
        const found = await postJson<{ results?: Array<{ documentTitle: string; excerpt: string }> }>(`${base}/second-brain/search`, {
          query: request.trim(),
          limit: 5,
        });
        snippets = found.ok && Array.isArray(found.data.results) ? found.data.results : [];
      }

      setStatus("The agent is working on it. This can take up to a minute...");
      const prompt = buildStarterPrompt(starter, { businessLine: progress.businessLine, request, snippets });
      const reply = await postJson<AgentRunResponse>(`${base}/deployments/${encodeURIComponent(agent.id)}/test`, { prompt });
      const result = describeAgentOutcome(reply.data);
      if (result.kind === "no_ai") return onNoAi();
      setOutcome(result);
      if (result.kind === "ok" || result.kind === "needs_info") {
        const saved = await saveTourProgress(workspaceId, { complete: ["agent"] });
        if (saved) onProgress(saved);
      }
    } catch (err) {
      if (err instanceof StepFailure) setFailure({ title: err.title, nextStep: err.nextStep });
      else {
        const f = friendlyError(err);
        setFailure({ title: f.title, nextStep: f.nextStep });
      }
    } finally {
      setRunning(false);
      setStatus(null);
    }
  };

  return (
    <TourPanel
      title="Run one agent for real"
      intro="Agents are AI helpers, each good at one kind of job. Pick one, give it a real task from your business and see what your AI makes."
    >
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px" }}>
        {AGENT_STARTERS.map((s) => {
          const selected = s.id === starterId;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                setStarterId(s.id);
                setOutcome(null);
                setFailure(null);
              }}
              style={{
                textAlign: "left",
                padding: "14px",
                borderRadius: "12px",
                cursor: "pointer",
                font: "inherit",
                color: "#fff",
                background: selected ? "rgba(78, 205, 196, 0.1)" : "rgba(255, 255, 255, 0.03)",
                border: `1px solid ${selected ? "rgba(78, 205, 196, 0.5)" : "rgba(255, 255, 255, 0.1)"}`,
              }}
            >
              <strong style={{ display: "block", fontSize: "14px", marginBottom: "4px" }}>{s.label}</strong>
              <span style={{ fontSize: "12.5px", color: TOUR_COLORS.muted }}>{s.description}</span>
            </button>
          );
        })}
      </div>

      {starter && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!running) run();
          }}
          style={{ display: "flex", flexDirection: "column", gap: "10px" }}
        >
          {!progress.businessLine && (
            <Notice tone="info" title="Tip">
              Finish step 1 (what your business does) so the agent knows who it&apos;s writing for.
            </Notice>
          )}
          <NexusTextarea
            label={starter.inputLabel}
            value={request}
            maxLength={MAX_STARTER_REQUEST}
            rows={3}
            onChange={(e) => setRequest(e.target.value)}
            placeholder={starter.placeholder}
          />
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <NexusButton type="submit" variant="primary" loading={running} disabled={!request.trim()} icon={<Play size={14} />}>
              Run the agent
            </NexusButton>
            {running && status && <span role="status" style={{ fontSize: "13px", color: TOUR_COLORS.muted }}>{status}</span>}
          </div>
        </form>
      )}

      {failure && (
        <Notice tone="error" title={failure.title}>
          {failure.nextStep}
        </Notice>
      )}

      {outcome?.kind === "failed" && (
        <Notice tone="error" title={outcome.title}>
          {outcome.nextStep}
        </Notice>
      )}

      {(outcome?.kind === "ok" || outcome?.kind === "needs_info") && (
        <>
          <p style={{ fontSize: "12.5px", color: TOUR_COLORS.muted, margin: 0 }}>
            Real answer from {agentName || "your agent"}, using your own AI. Nothing was sent or posted.
          </p>
          {outcome.kind === "needs_info" && (
            <Notice tone="warning" title={outcome.title}>
              <ul style={{ margin: "4px 0 0", paddingLeft: "18px" }}>
                {outcome.questions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
              Add these details to your request above and run it again.
            </Notice>
          )}
          <AnswerBox>{outcome.content}</AnswerBox>
        </>
      )}
    </TourPanel>
  );
}
