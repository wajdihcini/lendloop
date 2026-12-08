"use client";

import Link from "next/link";
import { SignInButton, SignedIn, SignedOut, UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Wrench, ShieldCheck, ArrowRight } from "lucide-react";

const CATEGORY_LABELS: Record<string, string> = {
  power_tools: "Power Tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  other: "Other",
};

export default function HomePage() {
  // Strictly data-minimized public query: returns only _id, name, and category.
  const availableTools = useQuery(api.tools.listPublicAvailable);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-stone-200 bg-white">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-stone-900">
            <Wrench className="w-5 h-5 text-emerald-600" />
            <span>LendLoop</span>
          </div>
          <div className="flex items-center gap-3">
            <SignedOut>
              <SignInButton mode="modal" forceRedirectUrl="/dashboard">
                <button className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 transition cursor-pointer">
                  Sign in to lend or borrow
                </button>
              </SignInButton>
            </SignedOut>
            <SignedIn>
              <Link
                href="/dashboard"
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 transition inline-flex items-center gap-1.5"
              >
                Open Dashboard <ArrowRight className="w-4 h-4" />
              </Link>
              <UserButton />
            </SignedIn>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-14 space-y-12">
        <section className="text-center max-w-2xl mx-auto space-y-4">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200">
            <ShieldCheck className="w-3.5 h-3.5" />
            Privacy-first neighborhood sharing
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-stone-900">
            Borrow what you need. Lend what you don&apos;t.
          </h1>
          <p className="text-stone-600 text-base">
            LendLoop connects neighbors to share tools safely—with automated
            request notifications and gentle return reminders. Sign in to view
            details, list your tools, or request a loan.
          </p>
          <div className="pt-2">
            <SignedOut>
              <SignInButton mode="modal" forceRedirectUrl="/dashboard">
                <button className="px-6 py-3 rounded-xl bg-stone-900 text-white text-sm font-medium hover:bg-stone-800 transition cursor-pointer">
                  Sign in to lend or borrow
                </button>
              </SignInButton>
            </SignedOut>
            <SignedIn>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-stone-900 text-white text-sm font-medium hover:bg-stone-800 transition"
              >
                Go to Neighborhood Board <ArrowRight className="w-4 h-4" />
              </Link>
            </SignedIn>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-stone-900">
              Currently Available Tools
            </h2>
            <span className="text-xs text-stone-500">
              Read-only preview · owner details hidden until sign-in
            </span>
          </div>

          {availableTools === undefined ? (
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-24 rounded-xl border border-stone-200 bg-white animate-pulse"
                />
              ))}
            </div>
          ) : availableTools.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-stone-500">
              No tools are listed yet. Sign in to share the first tool in your
              neighborhood.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4">
              {availableTools.map((tool) => (
                <div
                  key={tool._id}
                  className="rounded-xl border border-stone-200 bg-white p-5 flex flex-col justify-between gap-3"
                >
                  <div className="font-medium text-stone-900">{tool.name}</div>
                  <div>
                    <span className="inline-block text-xs px-2.5 py-1 rounded-full bg-stone-100 text-stone-700 font-medium">
                      {CATEGORY_LABELS[tool.category] ?? tool.category}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-stone-200 py-6 text-center text-xs text-stone-500">
        LendLoop · Built with Next.js, Clerk, Convex &amp; n8n
      </footer>
    </div>
  );
}
