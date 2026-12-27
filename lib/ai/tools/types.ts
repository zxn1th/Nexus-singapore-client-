import { z } from "zod";
import type { NexusToolDefinition, NexusToolParameterProperty } from "../types";

export type ToolRiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type ToolPermission =
  | "READ_LOCAL"
  | "WRITE_LOCAL"
  | "READ_MEMORY"
  | "WRITE_MEMORY"
  | "READ_EXTERNAL"
  | "WRITE_EXTERNAL"
  | "DESTRUCTIVE"
  | "FINANCIAL";

export interface NexusToolContext {
  userId: string;
  workspaceId: string;
  agentDeploymentId?: string;
  commandId?: string;
  conversationId?: string;
}

export interface NexusTool<TInput = any, TOutput = any> {
  key: string;
  name: string;
  description: string;
  inputSchema: z.ZodType<TInput, any, any>;
  riskLevel: ToolRiskLevel;
  requiredPermissions: ToolPermission[];
  execute(context: NexusToolContext, input: TInput): Promise<TOutput>;
}

/**
 * Converts a Zod Object schema to a normalized NexusToolDefinition
 */
export function zodToToolDefinition(
  key: string,
  description: string,
  schema: z.ZodObject<any>
): NexusToolDefinition {
  const shape = schema.shape;
  const properties: Record<string, NexusToolParameterProperty> = {};
  const required: string[] = [];

  for (const [propName, propSchema] of Object.entries(shape)) {
    const s = propSchema as any;
    let type = "string";
    let isOptional = false;
    let desc: string | undefined = s.description;
    let enumVals: string[] | undefined;

    let unwrap = s;
    if (unwrap._def?.typeName === "ZodOptional" || unwrap._def?.typeName === "ZodDefault") {
      isOptional = true;
      unwrap = unwrap._def.innerType;
    }

    const typeName = unwrap._def?.typeName;
    let items: NexusToolParameterProperty | undefined;
    if (typeName === "ZodString") {
      type = "string";
    } else if (typeName === "ZodNumber") {
      type = "number";
    } else if (typeName === "ZodBoolean") {
      type = "boolean";
    } else if (typeName === "ZodArray") {
      type = "array";
      const inner = unwrap._def.type;
      const innerTypeName = inner?._def?.typeName;
      let innerType = "string";
      if (innerTypeName === "ZodNumber") innerType = "number";
      else if (innerTypeName === "ZodBoolean") innerType = "boolean";
      else if (innerTypeName === "ZodObject") innerType = "object";
      items = { type: innerType };
    } else if (typeName === "ZodEnum") {
      type = "string";
      enumVals = unwrap._def.values;
    } else if (typeName === "ZodObject") {
      type = "object";
    }

    if (!desc && unwrap.description) {
      desc = unwrap.description;
    }

    properties[propName] = {
      type,
      description: desc,
      enum: enumVals,
      items,
    };

    if (!isOptional) {
      required.push(propName);
    }
  }

  return {
    name: key,
    description,
    parameters: {
      type: "object",
      properties,
      required: required.length > 0 ? required : undefined,
    },
  };
}
