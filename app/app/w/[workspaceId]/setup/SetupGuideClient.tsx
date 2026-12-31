"use client";

import { useState } from "react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { guidedGeminiModels, pickStarterModel } from "@/lib/ai/starter-models";
import {
  NO_STARTER_MODEL_ERROR,
  detectProviderFromKey,
  friendlyError,
  getSetupProvider,
  keyLooksLike,
  modelLabel,
  NO_PERMISSION_MESSAGE,
  normaliseKey,
  pickExistingConnection,
  setupGuideHref,
  type FriendlyError,
  type SetupProviderType,
} from "@/lib/ai/setup-guide";
import {
  ChooseStep,
  GetKeyStep,
  PasteStep,
  StepIndicator,
  SuccessStep,
  type WizardStep,
} from "./SetupSteps";
import SetupTour from "./SetupTour";
import SetupHelpChat from "./SetupHelpChat";
import { UsageConsentCard } from "@/components/nexus/UsageConsent";
import type { SetupProgress } from "@/lib/ai/setup-tour";

export interface ConnectedAiSummary {
  name: string;
  model: string | null;
}

interface SetupGuideClientProps {
  workspace: WorkspaceViewModel;
  initialStep: WizardStep;
  connectedAi: ConnectedAiSummary | null;
  /** Only owners and admins may save a key; everyone else sees who to ask. */
  canConnect: boolean;
  /** For the tour: whether a real AI is connected, and the saved checklist progress. */
  tourAiReady: boolean;
  initialProgress: SetupProgress;
}

interface ModelOption {
  id: string;
  displayName?: string;
  supportsTools?: boolean;
}

/** A step of the connect flow failed; carries what the user should be told. */
class SetupStepError extends Error {
  constructor(readonly friendly: FriendlyError) {
    super(friendly.title);
  }
}

interface ExistingConnection {
  id: string;
  name: string;
  providerType: string;
  isDefault: boolean;
}

async function getJson<T>(url: string): Promise<{ ok: boolean; data: T }> {
  const res = await fetch(url);
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, data };
}

async function postJson<T>(url: string, body: unknown): Promise<{ ok: boolean; data: T }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, data };
}

export default function SetupGuideClient({
  workspace,
  initialStep,
  connectedAi,
  canConnect,
  tourAiReady,
  initialProgress,
}: SetupGuideClientProps) {
  const [step, setStep] = useState<WizardStep>(initialStep);
  const [providerType, setProviderType] = useState<SetupProviderType | null>(null);
  const [keyValue, setKeyValue] = useState("");
  const [choices, setChoices] = useState<string[]>([]);
  const [selection, setSelection] = useState("");
  const resetChoices = () => { setChoices([]); setSelection(""); };
  const [testing, setTesting] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [connected, setConnected] = useState<{ providerName: string; modelName: string } | null>(null);

  const api = `/api/workspaces/${workspace.id}/ai/providers`;
  const card = getSetupProvider(providerType);
  const tourHref = setupGuideHref(workspace.id, "tour");

  const chooseProvider = (type: SetupProviderType) => {
    resetChoices();
    setProviderType(type);
    setError(null);
    setStep("key");
  };

  const switchCard = (type: SetupProviderType) => {
    resetChoices();
    setProviderType(type);
    setError(null);
  };

  const discover = async (type: SetupProviderType, apiKey: string) => {
    setProgress("Choosing a good model for you...");
    const listed = await postJson<{ models?: ModelOption[]; error?: string }>(`${api}/models`, { providerType: type, apiKey });
    if (!listed.ok) throw new SetupStepError(friendlyError(listed.data, type));
    const models = Array.isArray(listed.data.models) ? listed.data.models : [];
    const choices = type === "GEMINI" ? guidedGeminiModels(models) : [];
    setChoices(choices);
    if (type === "GEMINI" && !choices.length) throw new SetupStepError(friendlyError(NO_STARTER_MODEL_ERROR, type));
    return { models, choices };
  };

  const showModels = async () => {
    const key = normaliseKey(keyValue);
    if (providerType !== "GEMINI" || !keyLooksLike(providerType, key) || testing) return;
    setTesting(true);
    setError(null);
    try {
      await discover(providerType, key);
    } catch (err) {
      setError(err instanceof SetupStepError ? err.friendly : friendlyError(err, providerType));
    } finally {
      setTesting(false);
      setProgress(null);
    }
  };

  /** Verify the selected model before replacing the workspace default. */
  const connect = async (type: SetupProviderType, apiKey: string) => {
    const { models, choices } = await discover(type, apiKey);
    const starter = type === "GEMINI" ? choices[0] : pickStarterModel(type, models);
    if (!starter || (selection && !choices.includes(selection))) {
      setSelection("");
      throw new SetupStepError(friendlyError(NO_STARTER_MODEL_ERROR, type));
    }
    // One bounded retry, within Flash Lite only. Never switch an explicit selection.
    const attempts = selection ? [selection] : [starter];
    if (type === "GEMINI" && !selection && starter.endsWith("-flash-lite")) {
      const backup = choices.find(id => id !== starter && id.endsWith("-flash-lite"));
      if (backup) attempts.push(backup);
    }

    setProgress("Testing your key with the selected model...");
    // Update a connection of the same kind instead of adding a duplicate.
    const listedConnections = await getJson<{ connections?: ExistingConnection[]; error?: string }>(api);
    if (!listedConnections.ok) throw new SetupStepError(friendlyError(listedConnections.data, type));
    const existing = pickExistingConnection(listedConnections.data.connections, type);
    const name = existing?.name || getSetupProvider(type)?.name || type;
    for (const model of attempts) {
      setProgress((model === attempts[0] ? "Testing " : "First model unavailable. Trying ") + model + "…");
      const saved = await postJson<{ connection?: { id: string }; error?: string; validationError?: FriendlyError }>(api, {
        id: existing?.id, name, providerType: type, apiKey,
        defaultModel: model, isDefault: true, verifyBeforeSave: true,
      });
      if (saved.ok && saved.data.connection) {
        return { providerName: name, modelName: modelLabel(model, models) };
      }
      const reason = saved.data.validationError;
      // Only retry an explicit rejection before save. A failed HTTP write can be ambiguous.
      if (model === attempts.at(-1) || !reason || !["network", "model_unavailable"].includes(reason.kind)) {
        throw new SetupStepError(reason ?? friendlyError(saved.data, type));
      }
    }
    throw new SetupStepError(friendlyError(NO_STARTER_MODEL_ERROR, type));
  };

  const handleTest = async () => {
    if (!providerType) return;
    const apiKey = normaliseKey(keyValue);
    if (!apiKey) {
      setError({ kind: "invalid_key", title: "Paste your key first", nextStep: "Copy the key from the website, then paste it in the box above." });
      return;
    }
    // Never send a key to a service it doesn't belong to; the paste step offers to switch cards.
    if (!keyLooksLike(providerType, apiKey)) return;
    setTesting(true);
    setError(null);
    try {
      const result = await connect(providerType, apiKey);
      setKeyValue(""); // The key now lives encrypted on the server; drop it from the page.
      setConnected(result);
      setStep("done");
    } catch (err) {
      setError(err instanceof SetupStepError ? err.friendly : friendlyError(err, providerType));
    } finally {
      setTesting(false);
      setProgress(null);
    }
  };

  const keyType = detectProviderFromKey(keyValue);

  return (
    <div className="workspace-subpage-shell">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="setup" />

      <div className="workspace-subpage-container narrow">
        <div className="workspace-subpage-hero">
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "16px", flexWrap: "wrap" }}>
            <div>
              <div className="hero-eyebrow">
                <span className="hero-eyebrow-dot" />
                <span>{step === "tour" ? "GUIDED TOUR" : "SET UP YOUR AI"}</span>
              </div>
              <h1 className="hero-title">Getting started</h1>
              <p className="hero-subtitle">
                {step === "tour" ? (
                  <>
                    Four short steps to see what NEXUS can do for <strong>{workspace.name}</strong>. Leave any time: your
                    progress is saved.
                  </>
                ) : (
                  <>
                    Connect an AI to <strong>{workspace.name}</strong> in about 2 minutes. No technical knowledge needed:
                    just follow the steps.
                  </>
                )}
              </p>
            </div>
            <SetupHelpChat workspaceId={workspace.id} setupHref={setupGuideHref(workspace.id)} />
          </div>
        </div>

        <UsageConsentCard />

        {step !== "tour" && canConnect && <StepIndicator step={step} />}

        {step !== "tour" && !canConnect && (
          <section
            role="status"
            style={{
              padding: "20px 24px",
              borderRadius: "16px",
              background: "rgba(223, 178, 113, 0.08)",
              border: "1px solid rgba(223, 178, 113, 0.35)",
              color: "#fff",
              fontSize: "14px",
              lineHeight: 1.6,
            }}
          >
            {NO_PERMISSION_MESSAGE}
          </section>
        )}

        {canConnect && step === "choose" && (
          <ChooseStep selected={providerType} onChoose={chooseProvider} connectedAi={connectedAi} tourHref={tourHref} />
        )}

        {canConnect && step === "key" && card && (
          <GetKeyStep card={card} onBack={() => setStep("choose")} onNext={() => setStep("paste")} />
        )}

        {canConnect && step === "paste" && card && (
          <PasteStep
            card={card}
            keyValue={keyValue}
            choices={choices}
            onShowModels={showModels}
            selection={selection}
            onSelectModel={model => { setSelection(model); setError(null); }}
            onKeyChange={(value) => {
              resetChoices();
              setKeyValue(value);
              setError(null);
            }}
            looksRight={keyLooksLike(card.type, keyValue)}
            detectedType={keyType}
            onSwitchCard={switchCard}
            testing={testing}
            progress={progress}
            error={error}
            onTest={handleTest}
            onBack={() => {
              resetChoices();
              setKeyValue(""); // Leaving the paste step: don't keep the key on the page.
              setError(null);
              setStep("key");
            }}
          />
        )}

        {step === "done" && connected && (
          <SuccessStep
            providerName={connected.providerName}
            modelName={connected.modelName}
            tourHref={tourHref}
            aiSetupHref={`/app/w/${workspace.id}/ai`}
          />
        )}

        {step === "tour" && (
          <SetupTour
            workspaceId={workspace.id}
            aiReady={tourAiReady}
            initialProgress={initialProgress}
            setupHref={setupGuideHref(workspace.id)}
          />
        )}
      </div>
    </div>
  );
}
