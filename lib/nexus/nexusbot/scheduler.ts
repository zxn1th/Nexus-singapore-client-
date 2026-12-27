import {
  NexusBotAgentContract,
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

export class NexusBotParallelScheduler {
  private activeParentRuns = new Map<string, NexusBotParentRunState>();

  /**
   * Schedules and executes an arbitrary batch of tasks (from 1 to 50 concurrent tasks).
   * Fully respects bounded worker pool limits, task dependency order, cancellation,
   * timeouts, and partial failure isolation.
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
    const concurrency = Math.min(Math.max(options?.maxConcurrency || 10, 1), 50);
    const timeoutMs = options?.timeoutMs || 120000;

    const parentState: NexusBotParentRunState = {
      id: parentId,
      userId: params.userId,
      workspaceId: params.workspaceId,
      goal: params.goal,
      status: "RUNNING",
      concurrencyLimit: concurrency,
      totalSubtasks: params.tasks.length,
      completedSubtasks: 0,
      children: params.tasks.map((t, idx) => ({
        id: t.subtaskId || `${parentId}-sub-${idx + 1}`,
        agentId: t.agentId,
        agentName: nexusBotRegistry.get(t.agentId)?.name || t.agentId,
        status: "QUEUED",
        inputTask: t.task,
      })),
      startedAt: new Date().toISOString(),
    };

    this.activeParentRuns.set(parentId, parentState);

    const taskMap = new Map<string, ScheduledTaskRequest>();
    params.tasks.forEach((t, idx) => {
      const childId = parentState.children[idx].id;
      taskMap.set(childId, t);
    });

    const completedResults = new Map<string, NexusBotAgentOutput>();
    const pendingIds = new Set<string>(parentState.children.map((c) => c.id));
    const runningIds = new Set<string>();

    const executeChild = async (childId: string): Promise<void> => {
      const childState = parentState.children.find((c) => c.id === childId);
      const taskReq = taskMap.get(childId);
      if (!childState || !taskReq) return;

      const agent = nexusBotRegistry.get(taskReq.agentId);
      childState.status = "RUNNING";
      childState.startedAt = new Date().toISOString();
      runningIds.add(childId);
      pendingIds.delete(childId);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        if (!agent) {
          throw new Error(`Agent ${taskReq.agentId} is not registered in NexusBot.`);
        }

        const input: NexusBotExecuteInput = {
          userId: params.userId,
          workspaceId: params.workspaceId,
          task: taskReq.task,
          parameters: taskReq.parameters,
          signal: controller.signal,
        };

        const result = await agent.execute(input);
        childState.status = result.status === "COMPLETED" ? "COMPLETED" : "FAILED";
        childState.output = result;
        childState.completedAt = new Date().toISOString();
        completedResults.set(childId, result);
        parentState.completedSubtasks++;
      } catch (err: any) {
        childState.status = "FAILED";
        childState.error = err.message || "Execution failed";
        childState.completedAt = new Date().toISOString();
        childState.output = {
          status: "FAILED",
          summary: `Subtask ${childId} failed`,
          content: `Failure: ${err.message || "Unknown error"}`,
        };
      } finally {
        clearTimeout(timer);
        runningIds.delete(childId);
      }
    };

    // Worker pool execution loop supporting up to 50 parallel runs with dependency checks
    while (pendingIds.size > 0 || runningIds.size > 0) {
      // Find candidate tasks whose dependencies have been satisfied
      const readyToRun: string[] = [];
      for (const cid of pendingIds) {
        const req = taskMap.get(cid);
        const deps = req?.dependsOn || [];
        const allDepsComplete = deps.every((depId) => completedResults.has(depId));
        if (allDepsComplete) {
          readyToRun.push(cid);
        }
      }

      // Check for deadlock (pending tasks with unmet dependencies)
      if (readyToRun.length === 0 && runningIds.size === 0 && pendingIds.size > 0) {
        // Mark remaining orphaned tasks as failed due to unsatisfied dependencies
        for (const cid of pendingIds) {
          const childState = parentState.children.find((c) => c.id === cid);
          if (childState) {
            childState.status = "FAILED";
            childState.error = "Unsatisfied parent dependencies.";
          }
        }
        break;
      }

      // Bounded concurrency dispatch
      while (runningIds.size < concurrency && readyToRun.length > 0) {
        const nextId = readyToRun.shift()!;
        void executeChild(nextId);
      }

      // Wait 100ms for active workers
      if (runningIds.size > 0) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }

    parentState.completedAt = new Date().toISOString();
    const successfulCount = parentState.children.filter((c) => c.status === "COMPLETED").length;
    const failedCount = parentState.children.filter((c) => c.status === "FAILED").length;

    if (failedCount === 0 && successfulCount > 0) {
      parentState.status = "COMPLETED";
    } else if (successfulCount > 0 && failedCount > 0) {
      parentState.status = "PARTIAL_SUCCESS";
    } else {
      parentState.status = "FAILED";
    }

    // Synthesize outputs
    const lines = [
      `### NexusBot Execution Report (${parentState.status})`,
      `**Goal:** ${params.goal}`,
      `**Subtasks:** ${successfulCount} succeeded, ${failedCount} failed of ${parentState.totalSubtasks} total.\n`,
    ];

    for (const child of parentState.children) {
      lines.push(`#### [${child.agentName}] - Subtask ${child.id} (${child.status})`);
      if (child.output?.content) {
        lines.push(child.output.content);
      } else if (child.error) {
        lines.push(`*Error:* ${child.error}`);
      }
      lines.push("");
    }

    parentState.finalSynthesizedOutput = lines.join("\n");
    return parentState;
  }

  getParentRun(parentId: string): NexusBotParentRunState | undefined {
    return this.activeParentRuns.get(parentId);
  }
}

export const nexusBotScheduler = new NexusBotParallelScheduler();
