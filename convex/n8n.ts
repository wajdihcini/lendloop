import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { signPayload } from "./lib/hmac";

const MAX_RETRIES = 2;

/**
 * Signs a minimal borrow-request payload with HMAC-SHA256 and delivers it to n8n.
 * Retries transient failures and records explicit audit events so nothing fails silently.
 */
export const sendRequestNotification = internalAction({
  args: {
    loanId: v.id("loans"),
    event: v.string(),
    status: v.string(),
    toolName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    recipientName: v.string(),
    recipientEmail: v.string(),
    actorName: v.string(),
  },
  handler: async (ctx, args) => {
    const webhookUrl = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    const idempotencyKey = `notify:${args.loanId}:${args.event}:${args.status}`;

    if (!webhookUrl || !secret) {
      await ctx.runMutation(internal.loans.recordAutomationEventIdempotent, {
        loanId: args.loanId,
        eventType: "request_notification",
        status: "skipped",
        idempotencyKey,
        summary: "n8n webhook not configured in environment (skipped)",
      });
      return;
    }

    // Data-minimized payload: only fields needed to compose the notification
    const payload = {
      idempotencyKey,
      event: args.event,
      loanId: args.loanId,
      status: args.status,
      toolName: args.toolName,
      startDate: args.startDate,
      endDate: args.endDate,
      recipient: {
        name: args.recipientName,
        email: args.recipientEmail,
      },
      actorName: args.actorName,
    };

    const rawBody = JSON.stringify(payload);
    let lastError = "Unknown error";

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const signature = await signPayload(secret, timestamp, rawBody);

        const res = await fetch(webhookUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-LendLoop-Timestamp": timestamp,
            "X-LendLoop-Signature": signature,
            "X-Idempotency-Key": idempotencyKey,
          },
          body: rawBody,
        });

        if (res.ok) {
          await ctx.runMutation(internal.loans.recordAutomationEventIdempotent, {
            loanId: args.loanId,
            eventType: "request_notification",
            status: "sent",
            idempotencyKey,
            summary: `Notification sent (${args.event.replace("loan.", "")})`,
          });
          return;
        }

        lastError = `HTTP ${res.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    await ctx.runMutation(internal.loans.recordAutomationEventIdempotent, {
      loanId: args.loanId,
      eventType: "automation_error",
      status: "failed",
      idempotencyKey: `${idempotencyKey}:failed`,
      summary: `Notification webhook failed after retries (${lastError})`,
    });
  },
});
