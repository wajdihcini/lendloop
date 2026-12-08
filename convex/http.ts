import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { verifyIncomingRequest } from "./lib/hmac";

const http = httpRouter();

/**
 * GET /api/n8n/overdue-loans
 * Called daily by the n8n Overdue Reminders workflow.
 * Requires valid HMAC-SHA256 signature over empty body (`${timestamp}.`).
 */
http.route({
  path: "/api/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const auth = await verifyIncomingRequest(request, "");
    if (!auth.ok) {
      return new Response(JSON.stringify({ error: auth.error }), {
        status: auth.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const loans = await ctx.runQuery(internal.loans.getOverdueLoansInternal, {
      todayIso,
    });

    // Only return loans not yet reminded today (idempotent read-side filter)
    const pendingReminders = loans.filter((l) => !l.alreadyRemindedToday);

    return new Response(
      JSON.stringify({
        date: todayIso,
        count: pendingReminders.length,
        loans: pendingReminders,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }
    );
  }),
});

/**
 * POST /api/n8n/reminder-status
 * Idempotent write-back endpoint called by n8n after sending each overdue reminder.
 * Verified via HMAC-SHA256 over the raw JSON body + timestamp replay window.
 */
http.route({
  path: "/api/n8n/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const auth = await verifyIncomingRequest(request, rawBody);
    if (!auth.ok) {
      return new Response(JSON.stringify({ error: auth.error }), {
        status: auth.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    let body: {
      loanId?: string;
      idempotencyKey?: string;
      status?: "sent" | "failed" | "skipped";
      summary?: string;
    };

    try {
      body = JSON.parse(rawBody);
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON payload." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (!body.loanId || !body.idempotencyKey) {
      return new Response(
        JSON.stringify({ error: "loanId and idempotencyKey are required." }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const result = await ctx.runMutation(
      internal.loans.recordAutomationEventIdempotent,
      {
        loanId: body.loanId as Id<"loans">,
        eventType: "overdue_reminder",
        status: body.status ?? "sent",
        idempotencyKey: body.idempotencyKey,
        summary: body.summary ?? "Overdue reminder sent via n8n",
      }
    );

    return new Response(JSON.stringify({ ok: true, ...result }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

export default http;
