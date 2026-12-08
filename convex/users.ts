import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";

/**
 * Provision or update the signed-in Clerk user in Convex.
 * Role defaults to "user" unless Clerk JWT publicMetadata explicitly includes role="admin".
 */
export const syncCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in required." });
    }

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();

    const name =
      identity.name ??
      [identity.givenName, identity.familyName].filter(Boolean).join(" ") ??
      identity.email?.split("@")[0] ??
      "Neighbor";
    const email = identity.email ?? "";

    // Optional Clerk custom JWT claim: { "role": "{{user.public_metadata.role}}" }
    const claimRole = (identity as Record<string, unknown>).role;
    const resolvedRole: "admin" | "user" = claimRole === "admin" ? "admin" : "user";

    if (existing) {
      await ctx.db.patch(existing._id, {
        name,
        email,
        // Preserve manual admin promotion in DB if already admin
        role: existing.role === "admin" ? "admin" : resolvedRole,
      });
      return existing._id;
    }

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      name,
      email,
      role: resolvedRole,
      isTrustedLender: false,
      createdAt: Date.now(),
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    return await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();
  },
});

/**
 * Admin-only: toggle "Trusted Lender" badge for a user.
 */
export const setTrustedLender = mutation({
  args: {
    userId: v.id("users"),
    isTrustedLender: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "User not found." });
    }
    await ctx.db.patch(args.userId, { isTrustedLender: args.isTrustedLender });
    return { userId: args.userId, isTrustedLender: args.isTrustedLender };
  },
});

/**
 * Admin-only: list all users for Trusted Lender management.
 */
export const listUsersAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").collect();
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      role: u.role,
      isTrustedLender: u.isTrustedLender,
      createdAt: u.createdAt,
    }));
  },
});
