import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const TOOL_CATEGORIES = v.union(
  v.literal("power_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("other")
);

export const TOOL_CONDITIONS = v.union(
  v.literal("like_new"),
  v.literal("good"),
  v.literal("fair")
);

export const LOAN_STATUSES = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned")
);

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    isTrustedLender: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_role", ["role"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: TOOL_CATEGORIES,
    condition: TOOL_CONDITIONS,
    description: v.string(),
    isAvailable: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_ownerId", ["ownerId"])
    .index("by_category", ["category"])
    .index("by_isAvailable", ["isAvailable"]),

  loans: defineTable({
    toolId: v.id("tools"),
    lenderId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD
    endDate: v.string(), // YYYY-MM-DD
    status: LOAN_STATUSES,
    notes: v.optional(v.string()),
    returnedAt: v.optional(v.number()),
    lastReminderSentAt: v.optional(v.number()),
    lastNotificationSentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_toolId", ["toolId"])
    .index("by_lenderId", ["lenderId"])
    .index("by_borrowerId", ["borrowerId"])
    .index("by_status", ["status"]),

  /**
   * Append-only audit log of n8n automation activity per loan.
   * Enforces idempotency via `by_idempotencyKey` so webhook retries never duplicate records.
   */
  automationEvents: defineTable({
    loanId: v.id("loans"),
    eventType: v.union(
      v.literal("request_notification"),
      v.literal("overdue_reminder"),
      v.literal("automation_error")
    ),
    status: v.union(v.literal("sent"), v.literal("failed"), v.literal("skipped")),
    idempotencyKey: v.string(),
    summary: v.string(),
    createdAt: v.number(),
  })
    .index("by_loanId", ["loanId"])
    .index("by_idempotencyKey", ["idempotencyKey"]),
});
