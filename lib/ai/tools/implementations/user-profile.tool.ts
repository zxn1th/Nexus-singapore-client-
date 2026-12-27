import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";
import { prisma } from "../../../prisma";

export const userProfileInputSchema = z.object({});

export type UserProfileInput = z.infer<typeof userProfileInputSchema>;

export const getUserProfileSafeTool: NexusTool<UserProfileInput> = {
  key: "get_user_profile_safe",
  name: "Get User Profile",
  description: "Retrieves safe non-sensitive profile information for the current user.",
  inputSchema: userProfileInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],

  async execute(context: NexusToolContext) {
    if (!context.userId) {
      throw new Error("No user identified in execution context.");
    }

    const user = await prisma.user.findUnique({
      where: { id: context.userId },
      select: {
        id: true,
        displayName: true,
        email: true,
        accountStatus: true,
        createdAt: true,
      },
    });

    if (!user) {
      throw new Error(`User not found: ${context.userId}`);
    }

    return {
      id: user.id,
      name: user.displayName || "NEXUS User",
      email: user.email,
      status: user.accountStatus,
      locale: "en-SG",
      joinedAt: user.createdAt.toISOString(),
    };
  },
};
