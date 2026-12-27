"use client";

import { useRef, useState } from "react";
import { FileUp, MessageCircleQuestion, Save } from "lucide-react";
import { NexusButton, NexusInput } from "@/components/nexus/ui";
import { TOUR_UPLOAD, checkTourUpload, cleanBusinessLine, MAX_BUSINESS_LINE, type SetupProgress } from "@/lib/ai/setup-tour";
import { MAX_ASK_QUESTION } from "@/lib/ai/setup-help";
import { isNoAiReply, postForm, postJson, saveTourProgress } from "./tour-api";
import { AnswerBox, Notice, SubStep, TourPanel, TOUR_COLORS } from "./tour-ui";

interface Props {
  workspaceId: string;
  progress: SetupProgress;
  onProgress: (progress: SetupProgress) => void;
  onNoAi: () => void;
}

interface FileState {
  name: string;
  status: "uploading" | "done" | "error";
  message?: string;
}

interface AskReply {
  answer?: string;
  sources?: string[];
  foundInFiles?: boolean;
  error?: string;
  nextStep?: string;
  code?: string;
}

const ACCEPT = TOUR_UPLOAD.extensions.map((e) => `.${e}`).join(",");

export default function TourSecondBrainStep({ workspaceId, progress, onProgress, onNoAi }: Props) {
  const [line, setLine] = useState(progress.businessLine || "");
  const [lineState, setLineState] = useState<"idle" | "saving" | "saved" | "error">(progress.businessLine ? "saved" : "idle");
  const [files, setFiles] = useState<FileState[]>([]);
  const [dragging, setDragging] = useState(false);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<AskReply | null>(null);
  const [askError, setAskError] = useState<{ title: string; nextStep?: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const base = `/api/workspaces/${workspaceId}`;

  const saveLine = async () => {
    const cleaned = cleanBusinessLine(line);
    if (!cleaned) return;
    setLineState("saving");
    try {
      const note = await postJson(`${base}/second-brain`, {
        title: "What my business does",
        content: cleaned,
        collection: "Getting started",
        tags: ["getting-started"],
      });
      if (!note.ok) throw new Error("not saved");
      const saved = await saveTourProgress(workspaceId, { businessLine: cleaned });
      if (saved) onProgress(saved);
      setLineState("saved");
    } catch {
      setLineState("error");
    }
  };

  const addFiles = async (picked: File[]) => {
    const room = TOUR_UPLOAD.maxFiles - files.filter((f) => f.status !== "error").length;
    const batch = picked.slice(0, Math.max(0, room));
    const skipped = picked.length - batch.length;
    for (const file of batch) {
      const problem = checkTourUpload(file);
      if (problem) {
        setFiles((prev) => [...prev, { name: file.name, status: "error", message: problem }]);
        continue;
      }
      setFiles((prev) => [...prev, { name: file.name, status: "uploading" }]);
      const form = new FormData();
      form.append("file", file);
      form.append("collection", "Getting started");
      let next: FileState;
      try {
        const reply = await postForm<{ error?: string }>(`${base}/second-brain/upload`, form);
        next = reply.ok
          ? { name: file.name, status: "done" }
          : { name: file.name, status: "error", message: reply.status === 400 && reply.data.error ? reply.data.error : "Couldn't add this file. Try again." };
      } catch {
        next = { name: file.name, status: "error", message: "Couldn't reach NEXUS. Check you're online and try again." };
      }
      setFiles((prev) => prev.map((f) => (f.name === file.name && f.status === "uploading" ? next : f)));
    }
    if (skipped > 0) {
      setFiles((prev) => [...prev, { name: `${skipped} more`, status: "error", message: `Only ${TOUR_UPLOAD.maxFiles} files here. Add more later in Second Brain.` }]);
    }
  };

  const ask = async () => {
    if (!question.trim()) return;
    setAsking(true);
    setAskError(null);
    setAnswer(null);
    try {
      const reply = await postJson<AskReply>(`${base}/setup/ask`, { question: question.trim() });
      if (isNoAiReply(reply)) return onNoAi();
      if (!reply.ok || !reply.data.answer) {
        setAskError({ title: reply.data.error || "Something went wrong", nextStep: reply.data.nextStep || "Try again in a moment." });
        return;
      }
      setAnswer(reply.data);
      const saved = await saveTourProgress(workspaceId, { complete: ["secondBrain"] });
      if (saved) onProgress(saved);
    } catch {
      setAskError({ title: "NEXUS couldn't reach the AI service", nextStep: "Check this computer is online, then try again." });
    } finally {
      setAsking(false);
    }
  };

  return (
    <TourPanel
      title="Build your Second Brain"
      intro="Your Second Brain is where NEXUS keeps what it knows about your business. Agents use it so their answers fit you."
    >
      <SubStep number={1} title="What does your business do?" done={lineState === "saved"}>
        <NexusInput
          label="One line is enough"
          value={line}
          maxLength={MAX_BUSINESS_LINE}
          onChange={(e) => {
            setLine(e.target.value);
            if (lineState !== "saving") setLineState("idle");
          }}
          placeholder="e.g. A home bakery in Tampines selling custom birthday cakes"
        />
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <NexusButton size="sm" variant="primary" onClick={saveLine} loading={lineState === "saving"} disabled={!cleanBusinessLine(line)} icon={<Save size={13} />}>
            Save to Second Brain
          </NexusButton>
          {lineState === "saved" && <span style={{ fontSize: "12.5px", color: TOUR_COLORS.teal }}>Saved as a note.</span>}
          {lineState === "error" && <span style={{ fontSize: "12.5px", color: TOUR_COLORS.red }}>Couldn&apos;t save that. Check you&apos;re online and try again.</span>}
        </div>
      </SubStep>

      <SubStep number={2} title={`Add 1 to ${TOUR_UPLOAD.maxFiles} files (optional)`} done={files.some((f) => f.status === "done")}>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            addFiles(Array.from(e.dataTransfer.files));
          }}
          style={{
            padding: "18px",
            borderRadius: "10px",
            border: `1px dashed ${dragging ? TOUR_COLORS.teal : "rgba(255, 255, 255, 0.2)"}`,
            background: dragging ? "rgba(78, 205, 196, 0.06)" : "transparent",
            textAlign: "center",
            fontSize: "13px",
            color: TOUR_COLORS.muted,
          }}
        >
          <p style={{ margin: "0 0 10px" }}>
            Drop a price list, menu, FAQ or brochure here. PDF, Word, Excel, CSV, PowerPoint, text or web page, up to 25 MB each.
          </p>
          <NexusButton size="sm" variant="secondary" onClick={() => fileInput.current?.click()} icon={<FileUp size={13} />}>
            Choose files
          </NexusButton>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={ACCEPT}
            hidden
            onChange={(e) => {
              addFiles(Array.from(e.target.files || []));
              e.target.value = "";
            }}
          />
        </div>
        {files.length > 0 && (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} style={{ color: f.status === "error" ? TOUR_COLORS.red : f.status === "done" ? TOUR_COLORS.teal : TOUR_COLORS.muted }}>
                {f.name}: {f.status === "uploading" ? "adding..." : f.status === "done" ? "added" : f.message}
              </li>
            ))}
          </ul>
        )}
      </SubStep>

      <SubStep number={3} title="Ask your Second Brain a question" done={Boolean(progress.steps.secondBrain)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!asking) ask();
          }}
          style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}
        >
          <div style={{ flex: "1 1 260px" }}>
            <NexusInput
              label="Your question"
              value={question}
              maxLength={MAX_ASK_QUESTION}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. What do we sell?"
            />
          </div>
          <NexusButton type="submit" variant="primary" loading={asking} disabled={!question.trim()} icon={<MessageCircleQuestion size={14} />}>
            Ask
          </NexusButton>
        </form>
        {askError && (
          <Notice tone="error" title={askError.title}>
            {askError.nextStep}
          </Notice>
        )}
        {answer?.answer && (
          <>
            <AnswerBox>{answer.answer}</AnswerBox>
            <p style={{ fontSize: "12px", color: TOUR_COLORS.muted, margin: 0 }}>
              {answer.foundInFiles && answer.sources?.length
                ? `Looked in: ${answer.sources.map((s) => `"${s}"`).join(", ")}. Your AI was told to answer only from these.`
                : "Nothing in your Second Brain matched, so NEXUS didn't guess."}
            </p>
          </>
        )}
      </SubStep>
    </TourPanel>
  );
}
