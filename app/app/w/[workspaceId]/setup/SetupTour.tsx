"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, PartyPopper } from "lucide-react";
import {
  TOUR_STEPS,
  countDone,
  nextTourStep,
  progressLabel,
  type SetupProgress,
  type TourStepId,
} from "@/lib/ai/setup-tour";
import TourSecondBrainStep from "./TourSecondBrainStep";
import TourAgentStep from "./TourAgentStep";
import { TourApprovalsStep, TourAutomationStep } from "./TourActionSteps";
import { Notice, TourPanel, TOUR_COLORS, linkButtonStyle } from "./tour-ui";

interface Props {
  workspaceId: string;
  /** False when the workspace has no real AI connected; the tour then points back to the setup guide. */
  aiReady: boolean;
  initialProgress: SetupProgress;
  setupHref: string;
}

/** The 4-step Getting started checklist. Progress is saved per workspace, so it can be left and resumed. */
export default function SetupTour({ workspaceId, aiReady, initialProgress, setupHref }: Props) {
  const [progress, setProgress] = useState<SetupProgress>(initialProgress);
  const [active, setActive] = useState<TourStepId>(nextTourStep(initialProgress) || "secondBrain");
  const [hasAi, setHasAi] = useState(aiReady);

  const onProgress = (next: SetupProgress) => {
    setProgress(next);
  };
  const onNoAi = () => setHasAi(false);

  if (!hasAi) {
    return (
      <TourPanel title="Connect your AI first" intro="The tour uses your own AI, so it shows what NEXUS will really do for you. It takes about 2 minutes.">
        <div>
          <Link href={setupHref} className="nexus-btn nexus-btn-primary nexus-btn-md" style={linkButtonStyle}>
            <span className="nexus-btn-content">Set up my AI</span>
          </Link>
        </div>
      </TourPanel>
    );
  }

  const allDone = countDone(progress) === TOUR_STEPS.length;
  const stepProps = { workspaceId, progress, onProgress };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <nav aria-label="Tour checklist">
        <p style={{ fontSize: "12px", fontWeight: 700, letterSpacing: "0.08em", color: TOUR_COLORS.muted, margin: "0 0 10px" }}>
          YOUR CHECKLIST · {progressLabel(progress)} DONE
        </p>
        <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "8px" }}>
          {TOUR_STEPS.map((s, i) => {
            const done = Boolean(progress.steps[s.id]);
            const isActive = s.id === active;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setActive(s.id)}
                  aria-current={isActive ? "step" : undefined}
                  style={{
                    width: "100%",
                    height: "100%",
                    textAlign: "left",
                    padding: "12px",
                    borderRadius: "12px",
                    cursor: "pointer",
                    font: "inherit",
                    color: "#fff",
                    background: isActive ? "rgba(78, 205, 196, 0.1)" : "rgba(255, 255, 255, 0.03)",
                    border: `1px solid ${isActive ? "rgba(78, 205, 196, 0.5)" : "rgba(255, 255, 255, 0.1)"}`,
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13.5px", fontWeight: 600 }}>
                    {done ? <CheckCircle2 size={15} color={TOUR_COLORS.teal} /> : <Circle size={15} color={TOUR_COLORS.muted} />}
                    {i + 1}. {s.title}
                  </span>
                  <span style={{ display: "block", fontSize: "12px", color: TOUR_COLORS.muted, marginTop: "4px" }}>{s.summary}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {allDone && (
        <Notice tone="success" title="You've finished Getting started">
          <PartyPopper size={13} style={{ verticalAlign: "-2px", marginRight: "4px" }} />
          NEXUS is ready. Open your workspace and type what you need in plain words.{" "}
          <Link href={`/app/w/${workspaceId}`} style={{ color: TOUR_COLORS.teal, fontWeight: 600 }}>
            Open my workspace
          </Link>
        </Notice>
      )}

      {active === "secondBrain" && <TourSecondBrainStep {...stepProps} onNoAi={onNoAi} />}
      {active === "agent" && <TourAgentStep {...stepProps} onNoAi={onNoAi} />}
      {active === "approvals" && <TourApprovalsStep {...stepProps} />}
      {active === "automation" && <TourAutomationStep {...stepProps} />}

      {!allDone && progress.steps[active] && nextTourStep(progress) && (
        <div>
          <button
            type="button"
            onClick={() => setActive(nextTourStep(progress)!)}
            style={{ background: "transparent", border: "none", color: TOUR_COLORS.teal, fontWeight: 600, fontSize: "13.5px", cursor: "pointer", padding: 0 }}
          >
            Next: {TOUR_STEPS.find((s) => s.id === nextTourStep(progress))?.title} →
          </button>
        </div>
      )}
    </div>
  );
}
