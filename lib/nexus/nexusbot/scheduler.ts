import type {
  NexusBotAgentOutput,
  NexusBotChildRunState,
  NexusBotExecuteInput,
  NexusBotParentRunState,
} from "./types";
import { nexusBotRegistry } from "./registry";

export interface ScheduledTaskRequest {
  agentId: string;
  subtaskId?: string;
  task: string;
  parameters?: Record<string, unknown>;
  dependsOn?: string[];
}

export interface ParallelSchedulerOptions {
  maxConcurrency?: number; // 1 to 50
  timeoutMs?: number;
  stopOnFirstFailure?: boolean;
}

const MAX_RETAINED_RUNS = 16;

export class NexusBotParallelScheduler {
  private parentRuns = new Map<string, NexusBotParentRunState>();

  /**
   * Execute a dependency graph with bounded concurrency. Failed prerequisites
   * cancel their dependents. Independent subtasks can still finish.
   */
  async executeBatch(
    params: {
      userId: string;
      workspaceId: string;
      parentRunId?: string;
      goal: string;
      tasks: ScheduledTaskRequest[];
    },
    options?: ParallelSchedulerOptions
  ): Promise<NexusBotParentRunState> {
    const parentId = params.parentRunId || crypto.randomUUID();
    if (this.parentRuns.get(parentId)?.status === "RUNNING") {
      throw new Error(`Parent run '${parentId}' is already running.`);
    }
    const requestedConcurrency = options?.maxConcurrency ?? 10;
    const concurrency = Number.isFinite(requestedConcurrency)
      ? Math.min(Math.max(Math.floor(requestedConcurrency), 1), 50)
      : 10;
    const requestedTimeout = options?.timeoutMs ?? 120_000;
    const timeoutMs = Number.isFinite(requestedTimeout)
      ? Math.max(1, Math.min(requestedTimeout, 2_147_483_647))
      : 120_000;

    const children = params.tasks.map((task, index): NexusBotChildRunState => ({
      id: task.subtaskId || `${parentId}-sub-${index + 1}`,
      agentId: task.agentId,
      agentName: nexusBotRegistry.get(task.agentId)?.name || task.agentId,
      status: "QUEUED",
      inputTask: task.task,
    }));
    const childrenById = new Map(children.map((child) => [child.id, child]));
    if (childrenById.size !== children.length) {
      throw new Error("Subtask IDs must be unique within a batch.");
    }

    const parentState: NexusBotParentRunState = {
      id: parentId,
      userId: params.userId,
      workspaceId: params.workspaceId,
      goal: params.goal,
      status: "RUNNING",
      concurrencyLimit: concurrency,
      totalSubtasks: children.length,
      completedSubtasks: 0,
      children,
      startedAt: new Date().toISOString(),
    };
    this.parentRuns.delete(parentId);
    this.parentRuns.set(parentId, parentState);

    const pending = new Map(children.map((child, index) => [child.id, params.tasks[index]]));
    const running = new Map<string, Promise<void>>();
    const cancelled = new AbortController();
    const finishChild = (child: NexusBotChildRunState, status: "COMPLETED" | "FAILED" | "CANCELLED", error?: string) => {
      child.status = status;
      child.completedAt = new Date().toISOString();
      child.error = error;
      parentState.completedSubtasks++;
      if (status === "FAILED" && options?.stopOnFirstFailure) {
        cancelled.abort(new Error("Stopped after a subtask failed."));
      }
    };

    const executeChild = async (child: NexusBotChildRunState, task: ScheduledTaskRequest): Promise<void> => {
      child.status = "RUNNING";
      child.startedAt = new Date().toISOString();
      const timeout = new AbortController();
      const signal = AbortSignal.any([cancelled.signal, timeout.signal]);
      const timer = setTimeout(() => {
        timeout.abort(new Error(`Subtask exceeded its ${timeoutMs}ms time limit.`));
      }, timeoutMs);
      let onAbort: (() => void) | undefined;
      try {
        const agent = nexusBotRegistry.get(task.agentId);
        if (!agent) throw new Error(`Agent '${task.agentId}' is not registered.`);

        const input: NexusBotExecuteInput = {
          userId: params.userId,
          workspaceId: params.workspaceId,
          agentKey: agent.id,
          task: task.task,
          parameters: task.parameters,
          signal,
        };
        const aborted = new Promise<never>((_resolve, reject) => {
          onAbort = () => reject(signal.reason);
          signal.addEventListener("abort", onAbort, { once: true });
        });
        const result: NexusBotAgentOutput = await Promise.race([aborted, agent.execute(input)]);
        signal.throwIfAborted();
        child.output = result;
        finishChild(child, result.status === "COMPLETED" ? "COMPLETED" : "FAILED");
      } catch (error) {
        finishChild(child, cancelled.signal.aborted ? "CANCELLED" : "FAILED", error instanceof Error ? error.message : "Execution failed.");
      } finally {
        clearTimeout(timer);
        if (onAbort) signal.removeEventListener("abort", onAbort);
      }
    };

    while (pending.size > 0 || running.size > 0) {
      const pendingCount = pending.size;
      for (const [childId, task] of pending) {
        const child = childrenById.get(childId)!;
        const dependencies = (task.dependsOn ?? []).map((id) => childrenById.get(id));

        if (cancelled.signal.aborted) {
          finishChild(child, "CANCELLED", String(cancelled.signal.reason.message));
        } else if (dependencies.some((dependency) => !dependency)) {
          finishChild(child, "FAILED", "One or more prerequisite subtasks do not exist.");
        } else if (dependencies.some((dependency) => dependency?.status === "FAILED" || dependency?.status === "CANCELLED")) {
          finishChild(child, "CANCELLED", "A prerequisite subtask did not complete.");
        } else if (running.size < concurrency && dependencies.every((dependency) => dependency?.status === "COMPLETED")) {
          const promise = executeChild(child, task).finally(() => running.delete(childId));
          running.set(childId, promise);
        } else {
          continue;
        }

        pending.delete(childId);
      }

      if (running.size > 0) {
        await Promise.race(running.values());
      } else if (pending.size === pendingCount) {
        for (const childId of pending.keys()) {
          finishChild(childrenById.get(childId)!, "FAILED", "Subtask dependency cycle.");
        }
        pending.clear();
      }
    }

    parentState.completedAt = new Date().toISOString();
    const successful = children.filter((child) => child.status === "COMPLETED").length;
    const failed = children.filter((child) => child.status === "FAILED").length;
    const skipped = children.length - successful - failed;
    parentState.status = successful === children.length && successful > 0
      ? "COMPLETED"
      : successful > 0 ? "PARTIAL_SUCCESS" : "FAILED";

    const lines = [
      `### NexusBot Execution Report (${parentState.status})`,
      `**Goal:** ${params.goal}`,
      `**Subtasks:** ${successful} succeeded, ${failed} failed, ${skipped} cancelled of ${children.length} total.\n`,
    ];

    for (const child of children) {
      lines.push(`#### [${child.agentName}] - Subtask ${child.id} (${child.status})`, child.output?.content || child.error || "", "");
    }

    parentState.finalSynthesizedOutput = lines.join("\n");
    const completedIds = Array.from(this.parentRuns.values())
      .filter((run) => run.status !== "RUNNING")
      .map((run) => run.id);
    for (const id of completedIds.slice(0, Math.max(0, completedIds.length - MAX_RETAINED_RUNS))) {
      this.parentRuns.delete(id);
    }
    return parentState;
  }

  getParentRun(parentId: string): NexusBotParentRunState | undefined {
    return this.parentRuns.get(parentId);
  }
}

export const nexusBotScheduler = new NexusBotParallelScheduler();
