import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export type AuthCtx = QueryCtx | MutationCtx;

/**
 * Resolves the authenticated Clerk user to their Convex `users` record.
 * Throws a structured ConvexError if unauthenticated or not yet provisioned.
 */
export async function requireUser(ctx: AuthCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in required." });
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();

  if (!user) {
    throw new ConvexError({
      code: "USER_NOT_SYNCED",
      message: "User profile is still initializing. Please retry in a moment.",
    });
  }

  return user;
}

/**
 * Enforces `admin` role strictly on the server (never trust client-side role checks).
 */
export async function requireAdmin(ctx: AuthCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Admin privileges required for this action.",
    });
  }
  return user;
}

/**
 * Enforces resource ownership unless the actor is an admin (when allowAdmin=true).
 */
export function assertOwnership(
  actor: Doc<"users">,
  ownerId: Id<"users">,
  options: { allowAdmin?: boolean } = {}
): void {
  const isOwner = actor._id === ownerId;
  const isAdmin = options.allowAdmin && actor.role === "admin";
  if (!isOwner && !isAdmin) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "You do not have permission to modify this resource.",
    });
  }
}
