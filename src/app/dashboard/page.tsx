"use client";

import { useState } from "react";
import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  Wrench,
  Plus,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Trash2,
  Shield,
  BadgeCheck,
  Clock,
  Bell,
} from "lucide-react";

type Category = "power_tools" | "garden" | "kitchen" | "camping" | "other";
type Condition = "like_new" | "good" | "fair";
type Tab = "browse" | "my_listings" | "my_requests" | "incoming" | "admin";

const CATEGORIES: { value: Category; label: string }[] = [
  { value: "power_tools", label: "Power Tools" },
  { value: "garden", label: "Garden" },
  { value: "kitchen", label: "Kitchen" },
  { value: "camping", label: "Camping" },
  { value: "other", label: "Other" },
];

const CONDITIONS: { value: Condition; label: string }[] = [
  { value: "like_new", label: "Like New" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
];

function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: "bg-amber-50 text-amber-800 border-amber-200",
    approved: "bg-emerald-50 text-emerald-800 border-emerald-200",
    declined: "bg-rose-50 text-rose-800 border-rose-200",
    returned: "bg-stone-100 text-stone-700 border-stone-200",
  };
  return (
    <span
      className={`text-xs px-2.5 py-0.5 rounded-full border font-medium capitalize ${
        styles[status] ?? "bg-stone-100 text-stone-700"
      }`}
    >
      {status}
    </span>
  );
}

export default function DashboardPage() {
  const me = useQuery(api.users.me);
  const [activeTab, setActiveTab] = useState<Tab>("browse");
  const [categoryFilter, setCategoryFilter] = useState<Category | "all">("all");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create/Edit Tool Modal State
  const [showToolModal, setShowToolModal] = useState(false);
  const [editingToolId, setEditingToolId] = useState<Id<"tools"> | null>(null);
  const [toolName, setToolName] = useState("");
  const [toolCategory, setToolCategory] = useState<Category>("power_tools");
  const [toolCondition, setToolCondition] = useState<Condition>("good");
  const [toolDescription, setToolDescription] = useState("");

  // Borrow Request Modal State
  const [borrowToolId, setBorrowToolId] = useState<Id<"tools"> | null>(null);
  const [borrowToolName, setBorrowToolName] = useState("");
  const [startDate, setStartDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [endDate, setEndDate] = useState(
    new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  );
  const [notes, setNotes] = useState("");

  // Queries
  const allTools = useQuery(
    api.tools.listAll,
    me ? { category: categoryFilter === "all" ? undefined : categoryFilter } : "skip"
  );
  const myListings = useQuery(api.tools.listMyListings, me ? {} : "skip");
  const myRequests = useQuery(api.loans.listMyRequests, me ? {} : "skip");
  const incomingRequests = useQuery(
    api.loans.listIncomingRequests,
    me ? {} : "skip"
  );
  const adminLoans = useQuery(
    api.loans.listAllAdmin,
    me?.role === "admin" ? {} : "skip"
  );
  const adminUsers = useQuery(
    api.users.listUsersAdmin,
    me?.role === "admin" ? {} : "skip"
  );

  // Mutations
  const createTool = useMutation(api.tools.create);
  const updateTool = useMutation(api.tools.update);
  const removeTool = useMutation(api.tools.remove);
  const createRequest = useMutation(api.loans.createRequest);
  const respondToRequest = useMutation(api.loans.respondToRequest);
  const markReturned = useMutation(api.loans.markReturned);
  const setTrustedLender = useMutation(api.users.setTrustedLender);

  const openNewToolModal = () => {
    setEditingToolId(null);
    setToolName("");
    setToolCategory("power_tools");
    setToolCondition("good");
    setToolDescription("");
    setShowToolModal(true);
  };

  const handleSaveTool = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      if (editingToolId) {
        await updateTool({
          toolId: editingToolId,
          name: toolName,
          category: toolCategory,
          condition: toolCondition,
          description: toolDescription,
        });
      } else {
        await createTool({
          name: toolName,
          category: toolCategory,
          condition: toolCondition,
          description: toolDescription,
        });
      }
      setShowToolModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save tool.");
    }
  };

  const handleBorrowSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!borrowToolId) return;
    setErrorMsg(null);
    try {
      await createRequest({
        toolId: borrowToolId,
        startDate,
        endDate,
        notes: notes || undefined,
      });
      setBorrowToolId(null);
      setNotes("");
      setActiveTab("my_requests");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to submit borrow request."
      );
    }
  };

  const runAction = async (fn: () => Promise<unknown>) => {
    setErrorMsg(null);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Action failed.");
    }
  };

  if (me === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-stone-500">
        Loading your neighborhood board...
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-stone-200 bg-white sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 font-semibold text-stone-900"
          >
            <Wrench className="w-5 h-5 text-emerald-600" />
            <span>LendLoop</span>
          </Link>
          <div className="flex items-center gap-3">
            {me?.role === "admin" && (
              <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-medium">
                <Shield className="w-3.5 h-3.5" /> Admin
              </span>
            )}
            <button
              onClick={openNewToolModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" /> List a Tool
            </button>
            <UserButton />
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 space-y-6">
        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center justify-between">
            <span>{errorMsg}</span>
            <button
              onClick={() => setErrorMsg(null)}
              className="text-xs underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <nav className="flex flex-wrap gap-2 border-b border-stone-200 pb-3">
          {(
            [
              ["browse", "Browse Tools"],
              ["my_listings", `My Listings (${myListings?.length ?? 0})`],
              ["my_requests", `My Requests (${myRequests?.length ?? 0})`],
              [
                "incoming",
                `Incoming Requests (${
                  incomingRequests?.filter((r) => r.status === "pending")
                    .length ?? 0
                })`,
              ],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                activeTab === id
                  ? "bg-stone-900 text-white"
                  : "bg-white text-stone-700 border border-stone-200 hover:bg-stone-50"
              }`}
            >
              {label}
            </button>
          ))}
          {me?.role === "admin" && (
            <button
              onClick={() => setActiveTab("admin")}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === "admin"
                  ? "bg-indigo-600 text-white"
                  : "bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100"
              }`}
            >
              <Shield className="w-4 h-4" /> Admin Panel
            </button>
          )}
        </nav>

        {/* TAB 1: BROWSE ALL TOOLS */}
        {activeTab === "browse" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setCategoryFilter("all")}
                className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer ${
                  categoryFilter === "all"
                    ? "bg-emerald-600 text-white"
                    : "bg-white border border-stone-200 text-stone-700"
                }`}
              >
                All Categories
              </button>
              {CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  onClick={() => setCategoryFilter(c.value)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer ${
                    categoryFilter === c.value
                      ? "bg-emerald-600 text-white"
                      : "bg-white border border-stone-200 text-stone-700"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {allTools?.map((tool) => {
                const isOwn = me?._id === tool.ownerId;
                return (
                  <div
                    key={tool._id}
                    className="rounded-xl border border-stone-200 bg-white p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-stone-900">
                          {tool.name}
                        </h3>
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${
                            tool.isAvailable
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-stone-100 text-stone-600"
                          }`}
                        >
                          {tool.isAvailable ? "Available" : "Borrowed"}
                        </span>
                      </div>
                      <p className="text-sm text-stone-600 line-clamp-3">
                        {tool.description}
                      </p>
                      <div className="flex flex-wrap gap-2 text-xs text-stone-500 pt-1">
                        <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-700">
                          {CATEGORIES.find((c) => c.value === tool.category)
                            ?.label ?? tool.category}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-700">
                          {CONDITIONS.find((c) => c.value === tool.condition)
                            ?.label ?? tool.condition}
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-2">
                      <div className="text-xs text-stone-600 flex items-center gap-1">
                        <span>{isOwn ? "Your listing" : tool.ownerName}</span>
                        {tool.ownerIsTrustedLender && (
                          <span
                            title="Trusted Lender"
                            className="inline-flex items-center gap-0.5 text-emerald-700 font-medium"
                          >
                            <BadgeCheck className="w-3.5 h-3.5" />
                            Trusted
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {!isOwn && tool.isAvailable && (
                          <button
                            onClick={() => {
                              setBorrowToolId(tool._id);
                              setBorrowToolName(tool.name);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 cursor-pointer"
                          >
                            Request Borrow
                          </button>
                        )}
                        {me?.role === "admin" && !isOwn && (
                          <button
                            onClick={() =>
                              runAction(() => removeTool({ toolId: tool._id }))
                            }
                            title="Admin remove listing"
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* TAB 2: MY LISTINGS */}
        {activeTab === "my_listings" && (
          <section className="space-y-3">
            {myListings?.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-stone-500">
                You haven&apos;t listed any tools yet.
              </div>
            ) : (
              myListings?.map((tool) => (
                <div
                  key={tool._id}
                  className="rounded-xl border border-stone-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="font-semibold text-stone-900">
                      {tool.name}
                    </div>
                    <div className="text-xs text-stone-500 mt-0.5">
                      {tool.category} · {tool.condition} ·{" "}
                      {tool.isAvailable ? "Available" : "Currently Borrowed"}
                    </div>
                    <p className="text-sm text-stone-600 mt-1">
                      {tool.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setEditingToolId(tool._id);
                        setToolName(tool.name);
                        setToolCategory(tool.category);
                        setToolCondition(tool.condition);
                        setToolDescription(tool.description);
                        setShowToolModal(true);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-stone-200 text-xs font-medium hover:bg-stone-50 cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() =>
                        runAction(() => removeTool({ toolId: tool._id }))
                      }
                      className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-medium hover:bg-rose-50 cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* TAB 3: MY REQUESTS */}
        {activeTab === "my_requests" && (
          <section className="space-y-3">
            {myRequests?.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-stone-500">
                You haven&apos;t requested any tools yet.
              </div>
            ) : (
              myRequests?.map((loan) => (
                <div
                  key={loan._id}
                  className="rounded-xl border border-stone-200 bg-white p-5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-stone-900">
                      {loan.toolName}
                    </div>
                    <StatusBadge status={loan.status} />
                  </div>
                  <div className="text-xs text-stone-500 flex flex-wrap gap-3">
                    <span>Lender: {loan.lenderName}</span>
                    <span>
                      Dates: {loan.startDate} → {loan.endDate}
                    </span>
                  </div>
                  {/* Bonus: Recent Automation Activity */}
                  {loan.recentAutomation.length > 0 && (
                    <div className="pt-2 border-t border-stone-100 flex flex-wrap gap-2">
                      {loan.recentAutomation.map((ev) => (
                        <span
                          key={ev._id}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-stone-50 border border-stone-200 text-stone-600"
                        >
                          <Bell className="w-3 h-3 text-emerald-600" />
                          {ev.summary} · {formatRelativeTime(ev.createdAt)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        )}

        {/* TAB 4: INCOMING REQUESTS */}
        {activeTab === "incoming" && (
          <section className="space-y-3">
            {incomingRequests?.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-stone-500">
                No incoming borrow requests yet.
              </div>
            ) : (
              incomingRequests?.map((loan) => (
                <div
                  key={loan._id}
                  className="rounded-xl border border-stone-200 bg-white p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-stone-900">
                        {loan.toolName}
                      </div>
                      <div className="text-xs text-stone-500 mt-0.5">
                        Requested by <strong>{loan.borrowerName}</strong> ·{" "}
                        {loan.startDate} → {loan.endDate}
                      </div>
                    </div>
                    <StatusBadge status={loan.status} />
                  </div>
                  {loan.notes && (
                    <p className="text-sm text-stone-600 bg-stone-50 rounded-lg p-3">
                      &ldquo;{loan.notes}&rdquo;
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-2">
                      {loan.recentAutomation.map((ev) => (
                        <span
                          key={ev._id}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-stone-50 border border-stone-200 text-stone-600"
                        >
                          <Clock className="w-3 h-3 text-emerald-600" />
                          {ev.summary} · {formatRelativeTime(ev.createdAt)}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      {loan.status === "pending" && (
                        <>
                          <button
                            onClick={() =>
                              runAction(() =>
                                respondToRequest({
                                  loanId: loan._id,
                                  decision: "approved",
                                })
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button
                            onClick={() =>
                              runAction(() =>
                                respondToRequest({
                                  loanId: loan._id,
                                  decision: "declined",
                                })
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-medium hover:bg-rose-50 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Decline
                          </button>
                        </>
                      )}
                      {loan.status === "approved" && (
                        <button
                          onClick={() =>
                            runAction(() => markReturned({ loanId: loan._id }))
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Mark Returned
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* TAB 5: ADMIN PANEL */}
        {activeTab === "admin" && me?.role === "admin" && (
          <section className="space-y-8">
            <div className="space-y-3">
              <h2 className="text-base font-semibold text-stone-900">
                Trusted Lenders Management
              </h2>
              <div className="rounded-xl border border-stone-200 bg-white divide-y divide-stone-100">
                {adminUsers?.map((u) => (
                  <div
                    key={u._id}
                    className="p-4 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="font-medium text-sm text-stone-900">
                        {u.name}{" "}
                        <span className="text-xs text-stone-500">
                          ({u.role})
                        </span>
                      </div>
                      <div className="text-xs text-stone-500">{u.email}</div>
                    </div>
                    <button
                      onClick={() =>
                        runAction(() =>
                          setTrustedLender({
                            userId: u._id,
                            isTrustedLender: !u.isTrustedLender,
                          })
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                        u.isTrustedLender
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                      }`}
                    >
                      {u.isTrustedLender
                        ? "Trusted Lender ✓"
                        : "Mark Trusted Lender"}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="text-base font-semibold text-stone-900">
                All Neighborhood Loans ({adminLoans?.length ?? 0})
              </h2>
              <div className="rounded-xl border border-stone-200 bg-white divide-y divide-stone-100">
                {adminLoans?.map((loan) => (
                  <div
                    key={loan._id}
                    className="p-4 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-medium text-sm text-stone-900">
                        {loan.toolName}
                      </div>
                      <div className="text-xs text-stone-500">
                        {loan.borrowerName} borrowing from {loan.lenderName} ·{" "}
                        {loan.startDate} → {loan.endDate}
                      </div>
                    </div>
                    <StatusBadge status={loan.status} />
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Modal: Create / Edit Tool */}
      {showToolModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSaveTool}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h2 className="text-lg font-semibold text-stone-900">
              {editingToolId ? "Edit Tool Listing" : "List a Tool"}
            </h2>
            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">Name</label>
              <input
                required
                value={toolName}
                onChange={(e) => setToolName(e.target.value)}
                placeholder="e.g. DeWalt 20V Cordless Drill"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700">
                  Category
                </label>
                <select
                  value={toolCategory}
                  onChange={(e) => setToolCategory(e.target.value as Category)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700">
                  Condition
                </label>
                <select
                  value={toolCondition}
                  onChange={(e) => setToolCondition(e.target.value as Condition)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                >
                  {CONDITIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">
                Short Description
              </label>
              <textarea
                required
                rows={3}
                value={toolDescription}
                onChange={(e) => setToolDescription(e.target.value)}
                placeholder="Includes 2 batteries, charger, and carrying case."
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowToolModal(false)}
                className="px-4 py-2 rounded-lg border border-stone-200 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 cursor-pointer"
              >
                Save Listing
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Request Borrow */}
      {borrowToolId && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleBorrowSubmit}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h2 className="text-lg font-semibold text-stone-900">
              Borrow: {borrowToolName}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700">
                  Start Date
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700">
                  End Date
                </label>
                <input
                  type="date"
                  required
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">
                Note to Neighbor (optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Need it for a weekend shelf project—can pick up Friday!"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBorrowToolId(null)}
                className="px-4 py-2 rounded-lg border border-stone-200 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-stone-900 text-white text-sm font-medium hover:bg-stone-800 cursor-pointer"
              >
                Send Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
