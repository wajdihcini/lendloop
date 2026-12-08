import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { TOOL_CATEGORIES, TOOL_CONDITIONS } from "./schema";
import { assertOwnership, requireUser } from "./lib/auth";

/**
 * PUBLIC (unauthenticated) read-only query.
 * Strict data minimization: returns ONLY `_id`, `name`, and `category` for available tools.
 * Zero owner PII, descriptions, or internal user IDs are ever exposed to public visitors.
 */
export const listPublicAvailable = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_isAvailable", (q) => q.eq("isAvailable", true))
      .order("desc")
      .collect();

    return tools.map((t) => ({
      _id: t._id,
      name: t.name,
      category: t.category,
    }));
  },
});

/**
 * Authenticated browse catalog with optional category filter.
 */
export const listAll = query({
  args: {
    category: v.optional(TOOL_CATEGORIES),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx);

    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .order("desc")
          .collect()
      : await ctx.db.query("tools").order("desc").collect();

    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        return {
          _id: tool._id,
          ownerId: tool.ownerId,
          ownerName: owner?.name ?? "Neighbor",
          ownerIsTrustedLender: owner?.isTrustedLender ?? false,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          isAvailable: tool.isAvailable,
          createdAt: tool.createdAt,
        };
      })
    );
  },
});

/**
 * Authenticated user's own tool listings.
 */
export const listMyListings = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return await ctx.db
      .query("tools")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .collect();
  },
});

/**
 * Create a new tool listing (authenticated user becomes owner).
 */
export const create = mutation({
  args: {
    name: v.string(),
    category: TOOL_CATEGORIES,
    condition: TOOL_CONDITIONS,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const name = args.name.trim();
    const description = args.description.trim();

    if (name.length < 2 || name.length > 100) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "Tool name must be between 2 and 100 characters.",
      });
    }
    if (description.length < 4 || description.length > 500) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "Description must be between 4 and 500 characters.",
      });
    }

    const now = Date.now();
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      name,
      category: args.category,
      condition: args.condition,
      description,
      isAvailable: true,
      createdAt: now,
      updatedAt: now,
    });
  },
});

/**
 * Edit a tool listing — STRICTLY owner-only (not even another user can edit).
 */
export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: TOOL_CATEGORIES,
    condition: TOOL_CONDITIONS,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Tool not found." });
    }
    assertOwnership(user, tool.ownerId, { allowAdmin: false });

    await ctx.db.patch(args.toolId, {
      name: args.name.trim(),
      category: args.category,
      condition: args.condition,
      description: args.description.trim(),
      updatedAt: Date.now(),
    });
    return args.toolId;
  },
});

/**
 * Remove a tool listing — owner OR admin can remove.
 */
export const remove = mutation({
  args: {
    toolId: v.id("tools"),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Tool not found." });
    }
    assertOwnership(user, tool.ownerId, { allowAdmin: true });

    // Prevent deleting a tool with an active approved loan unless admin forces cleanup
    const activeLoans = await ctx.db
      .query("loans")
      .withIndex("by_toolId", (q) => q.eq("toolId", args.toolId))
      .filter((q) => q.eq(q.field("status"), "approved"))
      .collect();

    if (activeLoans.length > 0 && user.role !== "admin") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Mark the active loan as returned before deleting this listing.",
      });
    }

    await ctx.db.delete(args.toolId);
    return { deleted: true, toolId: args.toolId };
  },
});
