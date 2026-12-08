import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { assertOwnership, requireAdmin, requireUser } from "./lib/auth";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateDateRange(startDate: string, endDate: string) {
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Dates must use YYYY-MM-DD format.",
    });
  }
  if (endDate < startDate) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "End date must be on or after start date.",
    });
  }
}

async function hydrateLoans(
  ctx: { db: any },
  loans: Doc<"loans">[]
) {
  return await Promise.all(
    loans.map(async (loan) => {
      const [tool, lender, borrower, recentEvents] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.lenderId),
        ctx.db.get(loan.borrowerId),
        ctx.db
          .query("automationEvents")
          .withIndex("by_loanId", (q: any) => q.eq("loanId", loan._id))
          .order("desc")
          .take(3),
      ]);

      return {
        ...loan,
        toolName: tool?.name ?? "Removed tool",
        toolCategory: tool?.category ?? "other",
        lenderName: lender?.name ?? "Neighbor",
        lenderIsTrusted: lender?.isTrustedLender ?? false,
        borrowerName: borrower?.name ?? "Neighbor",
        recentAutomation: recentEvents.map((e: Doc<"automationEvents">) => ({
          _id: e._id,
          eventType: e.eventType,
          status: e.status,
          summary: e.summary,
          createdAt: e.createdAt,
        })),
      };
    })
  );
}

/**
 * Authenticated user requests to borrow another neighbor's available tool.
 */
export const createRequest = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const borrower = await requireUser(ctx);
    validateDateRange(args.startDate, args.endDate);

    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Tool not found." });
    }
    if (tool.ownerId === borrower._id) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "You cannot borrow your own tool.",
      });
    }
    if (!tool.isAvailable) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "This tool is currently borrowed.",
      });
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      lenderId: tool.ownerId,
      borrowerId: borrower._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending",
      notes: args.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    });

    const lender = await ctx.db.get(tool.ownerId);

    // Fire signed, data-minimized n8n webhook asynchronously
    await ctx.scheduler.runAfter(0, internal.n8n.sendRequestNotification, {
      loanId,
      event: "loan.requested",
      status: "pending",
      toolName: tool.name,
      startDate: args.startDate,
      endDate: args.endDate,
      recipientName: lender?.name ?? "Lender",
      recipientEmail: lender?.email ?? "",
      actorName: borrower.name,
    });

    return loanId;
  },
});

/**
 * Tool owner approves or declines a pending borrow request.
 */
export const respondToRequest = mutation({
  args: {
    loanId: v.id("loans"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, args) => {
    const lender = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Loan request not found." });
    }
    assertOwnership(lender, loan.lenderId, { allowAdmin: false });

    if (loan.status !== "pending") {
      throw new ConvexError({
        code: "CONFLICT",
        message: `Cannot ${args.decision} a request that is already ${loan.status}.`,
      });
    }

    const tool = await ctx.db.get(loan.toolId);
    if (!tool) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Tool no longer exists." });
    }

    if (args.decision === "approved") {
      if (!tool.isAvailable) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "Tool is already marked as borrowed.",
        });
      }
      await ctx.db.patch(tool._id, { isAvailable: false, updatedAt: Date.now() });
    }

    await ctx.db.patch(loan._id, {
      status: args.decision,
      updatedAt: Date.now(),
    });

    const borrower = await ctx.db.get(loan.borrowerId);

    await ctx.scheduler.runAfter(0, internal.n8n.sendRequestNotification, {
      loanId: loan._id,
      event: args.decision === "approved" ? "loan.approved" : "loan.declined",
      status: args.decision,
      toolName: tool.name,
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientName: borrower?.name ?? "Borrower",
      recipientEmail: borrower?.email ?? "",
      actorName: lender.name,
    });

    return { loanId: loan._id, status: args.decision };
  },
});

/**
 * Tool owner marks an approved loan as returned and restores availability.
 */
export const markReturned = mutation({
  args: {
    loanId: v.id("loans"),
  },
  handler: async (ctx, args) => {
    const lender = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Loan not found." });
    }
    assertOwnership(lender, loan.lenderId, { allowAdmin: false });

    if (loan.status !== "approved") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Only approved loans can be marked as returned.",
      });
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: "returned",
      returnedAt: now,
      updatedAt: now,
    });

    const tool = await ctx.db.get(loan.toolId);
    if (tool) {
      await ctx.db.patch(tool._id, { isAvailable: true, updatedAt: now });
    }

    const borrower = await ctx.db.get(loan.borrowerId);

    await ctx.scheduler.runAfter(0, internal.n8n.sendRequestNotification, {
      loanId: loan._id,
      event: "loan.returned",
      status: "returned",
      toolName: tool?.name ?? "Tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientName: borrower?.name ?? "Borrower",
      recipientEmail: borrower?.email ?? "",
      actorName: lender.name,
    });

    return { loanId: loan._id, status: "returned" };
  },
});

/**
 * Requests made BY the signed-in user.
 */
export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrowerId", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .collect();
    return await hydrateLoans(ctx, loans);
  },
});

/**
 * Incoming requests ON the signed-in user's tools.
 */
export const listIncomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lenderId", (q) => q.eq("lenderId", user._id))
      .order("desc")
      .collect();
    return await hydrateLoans(ctx, loans);
  },
});

/**
 * Admin-only: view all loans across the neighborhood.
 */
export const listAllAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").collect();
    return await hydrateLoans(ctx, loans);
  },
});

/**
 * Internal query invoked by HMAC-authenticated Convex HTTP endpoint for n8n daily overdue job.
 * Data-minimized: returns only fields needed to send the reminder.
 */
export const getOverdueLoansInternal = internalQuery({
  args: { todayIso: v.string() },
  handler: async (ctx, args) => {
    const approvedLoans = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();

    const overdue = approvedLoans.filter((loan) => loan.endDate < args.todayIso);

    return await Promise.all(
      overdue.map(async (loan) => {
        const [tool, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.borrowerId),
        ]);
        const idempotencyKey = `overdue:${loan._id}:${args.todayIso}`;
        const existingEvent = await ctx.db
          .query("automationEvents")
          .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", idempotencyKey))
          .unique();

        return {
          loanId: loan._id,
          toolName: tool?.name ?? "Borrowed tool",
          endDate: loan.endDate,
          borrowerName: borrower?.name ?? "Neighbor",
          borrowerEmail: borrower?.email ?? "",
          idempotencyKey,
          alreadyRemindedToday: Boolean(existingEvent),
        };
      })
    );
  },
});

/**
 * Idempotent write-back used by both Convex->n8n notification action and n8n->Convex HTTP callbacks.
 * Duplicate idempotencyKeys return `{ duplicate: true }` without creating duplicate records.
 */
export const recordAutomationEventIdempotent = internalMutation({
  args: {
    loanId: v.id("loans"),
    eventType: v.union(
      v.literal("request_notification"),
      v.literal("overdue_reminder"),
      v.literal("automation_error")
    ),
    status: v.union(v.literal("sent"), v.literal("failed"), v.literal("skipped")),
    idempotencyKey: v.string(),
    summary: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();

    if (existing) {
      return { duplicate: true, eventId: existing._id };
    }

    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      return { duplicate: false, missingLoan: true };
    }

    const now = Date.now();
    const eventId = await ctx.db.insert("automationEvents", {
      loanId: args.loanId,
      eventType: args.eventType,
      status: args.status,
      idempotencyKey: args.idempotencyKey,
      summary: args.summary,
      createdAt: now,
    });

    if (args.eventType === "overdue_reminder" && args.status === "sent") {
      await ctx.db.patch(args.loanId, { lastReminderSentAt: now });
    } else if (args.eventType === "request_notification" && args.status === "sent") {
      await ctx.db.patch(args.loanId, { lastNotificationSentAt: now });
    }

    return { duplicate: false, eventId };
  },
});
