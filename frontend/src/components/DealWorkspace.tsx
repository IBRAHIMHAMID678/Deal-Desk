"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  Loader2,
  MessageSquarePlus,
  PanelLeft,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Badge, Button, Input, Textarea } from "./ui/primitives";
import { CatalogModal } from "./CatalogModal";
import { MarkdownView } from "./MarkdownView";
import {
  apiHealth,
  createDeal,
  deleteDeal,
  exportDownloadUrl,
  fetchDealDetail,
  fetchDeals,
  streamPostSse,
} from "@/lib/api";
import type { Deal, DealEvent, DealStatus, WorkspaceFile } from "@/lib/types";
import { cn, formatMoney } from "@/lib/utils";

const STATUS_DOT: Record<DealStatus, string> = {
  new: "bg-slate-400",
  running: "bg-[var(--z-blue-500)] animate-pulse",
  awaiting_approval: "bg-amber-500",
  needs_clarification: "bg-amber-500",
  ready: "bg-emerald-500",
  approved: "bg-emerald-600",
  rejected: "bg-rose-500",
};

export function DealWorkspace() {
  const [deals, setDeals] = useState<Deal[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeDeal, setActiveDeal] = useState<Deal | null>(null);
  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const [events, setEvents] = useState<DealEvent[]>([]);

  // Composer state
  const [composerText, setComposerText] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [optUrl, setOptUrl] = useState("");
  const [optBudget, setOptBudget] = useState("");
  const [optWeeks, setOptWeeks] = useState("");
  const [optDiscount, setOptDiscount] = useState("");
  const [optAutonomy, setOptAutonomy] = useState<"ask_for_approval" | "auto">(
    "ask_for_approval"
  );

  // Live UI state
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState("");
  const [traceExpanded, setTraceExpanded] = useState(true);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [approvalNote, setApprovalNote] = useState("");
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [healthInfo, setHealthInfo] = useState<{
    persistence: string;
    orchestrator_model: string;
  } | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);

  async function refreshDealsList() {
    const list = await fetchDeals();
    setDeals(list);
    return list;
  }

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth >= 768) {
      setSidebarOpen(true);
    }
    apiHealth()
      .then((h) => setHealthInfo(h))
      .catch(() => {});
    refreshDealsList().catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedId && (events.length > 0 || streaming)) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [events.length, streaming, selectedId]);

  async function openDeal(id: string) {
    setSelectedId(id);
    setStreamError("");
    setDetailsExpanded(false);
    const detail = await fetchDealDetail(id);
    setActiveDeal(detail.deal);
    setFiles(detail.files);
    setEvents(detail.events);
    setTraceExpanded(detail.deal.status === "running");
  }

  function startNewChat() {
    setSelectedId(null);
    setActiveDeal(null);
    setFiles([]);
    setEvents([]);
    setStreamError("");
    setApprovalNote("");
    setDetailsExpanded(false);
  }

  function handleSseEvent(eventName: string, data: Record<string, unknown>) {
    if (eventName === "started" && typeof data.deal_id === "string") {
      setSelectedId(data.deal_id);
      setTraceExpanded(true);
    } else if (eventName === "plan" && Array.isArray(data.todos)) {
      setActiveDeal((prev) =>
        prev
          ? { ...prev, plan_steps: data.todos as Deal["plan_steps"] }
          : ({
              id: String(data.deal_id || ""),
              plan_steps: data.todos as Deal["plan_steps"],
            } as Deal)
      );
      if (data.event) {
        setEvents((prev) => [...prev, data.event as DealEvent]);
      }
    } else if (eventName === "trace" || eventName === "chat") {
      setEvents((prev) => [...prev, data as unknown as DealEvent]);
    } else if (eventName === "files" && Array.isArray(data.files)) {
      setFiles(data.files as WorkspaceFile[]);
    } else if (eventName === "deal_update") {
      if (data.deal) {
        const d = data.deal as Deal;
        setActiveDeal(d);
        setSelectedId(d.id);
      }
      if (Array.isArray(data.files)) setFiles(data.files as WorkspaceFile[]);
    } else if (eventName === "paused" || eventName === "done") {
      if (data.deal) {
        const d = data.deal as Deal;
        setActiveDeal(d);
        setSelectedId(d.id);
      }
      if (Array.isArray(data.files)) setFiles(data.files as WorkspaceFile[]);
      if (Array.isArray(data.events)) setEvents(data.events as DealEvent[]);
      setTraceExpanded(false);
    } else if (eventName === "error") {
      setStreamError(String(data.message || "Agent execution failed"));
      if (data.event) setEvents((prev) => [...prev, data.event as DealEvent]);
    }
  }

  async function handleSubmitComposer(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const raw = composerText.trim();
    if ((!raw && !optUrl.trim()) || streaming) return;

    setStreamError("");
    setStreaming(true);
    setTraceExpanded(true);

    try {
      if (!selectedId || !activeDeal) {
        // Start a brand-new deal chat directly from natural input (or structured fields if toggled)
        let resolvedDealId = "";
        if (optUrl.trim()) {
          const created = await createDeal({
            title: `${optUrl.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]} — Deal Scope`,
            prospect_name: optUrl
              .replace(/^https?:\/\/(www\.)?/, "")
              .split("/")[0]
              .split(".")[0],
            prospect_url: optUrl.trim(),
            discovery_notes: raw || `Scope deal for ${optUrl.trim()}`,
            target_budget: optBudget ? Number(optBudget) : null,
            target_weeks: optWeeks ? Number(optWeeks) : null,
            requested_discount_pct: Number(optDiscount || 0),
            autonomy_mode: optAutonomy,
          });
          resolvedDealId = created.id;
          setSelectedId(created.id);
          setActiveDeal(created);
          setComposerText("");
          setOptUrl("");
          setOptBudget("");
          setOptWeeks("");
          setOptDiscount("");
          setShowOptions(false);
          await streamPostSse(
            `/api/deals/${created.id}/run`,
            null,
            handleSseEvent
          );
        } else {
          setComposerText("");
          await streamPostSse(
            "/api/chat/start",
            { message: raw, autonomy_mode: optAutonomy },
            (ev, data) => {
              if (ev === "started" && typeof data.deal_id === "string") {
                resolvedDealId = data.deal_id;
              }
              handleSseEvent(ev, data);
            }
          );
        }

        const list = await refreshDealsList();
        const target = resolvedDealId || list[0]?.id;
        if (target) await openDeal(target);
      } else {
        // Follow-up message inside existing deal chat
        setComposerText("");
        setEvents((prev) => [
          ...prev,
          {
            id: Date.now(),
            deal_id: activeDeal.id,
            entry_type: "chat",
            role: "user",
            content: raw,
            created_at: new Date().toISOString(),
          },
        ]);
        await streamPostSse(
          `/api/deals/${activeDeal.id}/chat`,
          { message: raw },
          handleSseEvent
        );
        await refreshDealsList();
        await openDeal(activeDeal.id);
      }
    } catch (err) {
      setStreamError(
        err instanceof Error ? err.message : "Failed to run agent"
      );
    } finally {
      setStreaming(false);
    }
  }

  async function handleResolve(
    action: "approve_override" | "trim_to_budget" | "request_clarification"
  ) {
    if (!activeDeal || streaming) return;
    setStreaming(true);
    setTraceExpanded(true);
    setStreamError("");
    try {
      await streamPostSse(
        `/api/deals/${activeDeal.id}/resolve`,
        { action, note: approvalNote },
        handleSseEvent
      );
      setApprovalNote("");
      await refreshDealsList();
      await openDeal(activeDeal.id);
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : "Resolution failed");
    } finally {
      setStreaming(false);
    }
  }

  async function handleDelete(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    await deleteDeal(id);
    const remaining = deals.filter((d) => d.id !== id);
    setDeals(remaining);
    if (selectedId === id) {
      startNewChat();
    }
  }

  const traceEvents = useMemo(
    () =>
      events.filter(
        (e) => e.entry_type === "trace" || e.entry_type === "approval"
      ),
    [events]
  );

  const chatMessages = useMemo(
    () => events.filter((e) => e.entry_type === "chat"),
    [events]
  );

  const econ = activeDeal?.calculated_economics || {};
  const scope = activeDeal?.scope_analysis || {};
  const crawl = activeDeal?.crawl_report || {};
  const hasArtifacts = Boolean(econ.line_items?.length || files.length > 0);

  return (
    <div className="z360-canvas flex h-screen overflow-hidden relative">
      {/* Slim Collapsible Left History Sidebar (overlay drawer on mobile, static rail on md+) */}
      {sidebarOpen && (
        <>
          <div
            className="fixed inset-0 z-30 bg-slate-950/25 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-white/95 md:static">
          <div className="flex h-14 items-center justify-between px-4 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--z-blue-500)] to-[var(--z-blue-700)] text-white font-bold text-xs">
                D
              </div>
              <span className="text-sm font-bold tracking-tight text-[var(--z-ink-900)]">
                DealDesk
              </span>
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              className="rounded-lg p-1.5 text-[var(--z-ink-500)] hover:bg-[var(--z-ink-100)] cursor-pointer"
              aria-label="Collapse sidebar"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          </div>

          <div className="p-3">
            <Button
              onClick={startNewChat}
              className="w-full justify-start"
              size="sm"
            >
              <MessageSquarePlus className="h-4 w-4" />
              New Deal Chat
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto px-3 space-y-1">
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--z-ink-500)]">
              Recent Chats ({deals.length})
            </div>
            {deals.length === 0 ? (
              <p className="px-2 py-3 text-xs text-[var(--z-ink-500)]">
                No deals yet. Start a conversation on the right.
              </p>
            ) : (
              deals.map((d) => {
                const isSelected = d.id === selectedId;
                return (
                  <div
                    key={d.id}
                    onClick={() => openDeal(d.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openDeal(d.id);
                      }
                    }}
                    className={cn(
                      "group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs transition-colors cursor-pointer",
                      isSelected
                        ? "bg-[var(--z-blue-50)] text-[var(--z-blue-900)] font-semibold border border-[var(--z-blue-200)]"
                        : "text-[var(--z-ink-700)] hover:bg-[var(--z-off-white)]"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          "h-2 w-2 shrink-0 rounded-full",
                          STATUS_DOT[d.status] || STATUS_DOT.new
                        )}
                      />
                      <span className="truncate">{d.prospect_name}</span>
                    </div>
                    <button
                      onClick={(e) => handleDelete(d.id, e)}
                      className="opacity-0 group-hover:opacity-100 rounded p-1 text-[var(--z-ink-300)] hover:text-rose-600 cursor-pointer"
                      aria-label={`Delete ${d.prospect_name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-[var(--border-subtle)] p-3 space-y-2">
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-start"
              onClick={() => setCatalogOpen(true)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--z-blue-700)]" />
              Catalog & Rules
            </Button>
            {healthInfo && (
              <div className="flex items-center gap-1.5 px-2 text-[10px] text-[var(--z-ink-500)]">
                <Database className="h-3 w-3 text-[var(--z-blue-700)]" />
                <span>
                  {healthInfo.persistence === "supabase"
                    ? "Supabase Connected"
                    : "Local DB · Schema Ready"}
                </span>
              </div>
            )}
          </div>
        </aside>
        </>
      )}

      {/* Main Single-Chat Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Minimal Header */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-white/80 backdrop-blur-md px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            {!sidebarOpen && (
              <button
                onClick={() => setSidebarOpen(true)}
                className="rounded-lg p-1.5 text-[var(--z-ink-500)] hover:bg-[var(--z-ink-100)] cursor-pointer"
                aria-label="Open sidebar"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
            )}
            <span className="truncate text-sm font-semibold text-[var(--z-ink-900)]">
              {activeDeal ? activeDeal.title : "New Deal Desk Analysis"}
            </span>
            {activeDeal?.prospect_url && (
              <a
                href={activeDeal.prospect_url}
                target="_blank"
                rel="noreferrer"
                className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[var(--z-blue-200)] bg-[var(--z-blue-50)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--z-blue-700)] hover:border-[var(--z-blue-500)]"
              >
                <Globe className="h-3 w-3" />
                {activeDeal.prospect_url.replace(/^https?:\/\//, "")}
              </a>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!sidebarOpen && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCatalogOpen(true)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Catalog & Rules</span>
              </Button>
            )}
            {activeDeal && (
              <Button variant="ghost" size="sm" onClick={startNewChat}>
                <MessageSquarePlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New Chat</span>
              </Button>
            )}
          </div>
        </header>

        {/* Scrollable Chat Stream */}
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-5">
            {!activeDeal && !streaming ? (
              /* Clean Centered Welcome Screen */
              <div className="pt-10 sm:pt-16 text-center space-y-5">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--z-blue-200)] bg-[var(--z-blue-50)] px-3 py-1 text-xs font-semibold text-[var(--z-blue-700)]">
                  <Sparkles className="h-3.5 w-3.5" />
                  Z360 LangGraph Deep Agent
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--z-ink-900)]">
                  Drop a client website and what they want.
                </h1>
                <p className="mx-auto max-w-xl text-sm leading-relaxed text-[var(--z-ink-500)]">
                  I inspect their live website, check your database service catalog and margin rules, flag traps before you promise anything, and generate real <strong>PDF</strong>, <strong>Word (.docx)</strong>, and <strong>CSV</strong> files.
                </p>

                <div className="mx-auto max-w-xl pt-4 text-left space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--z-ink-500)]">
                    Try a real website prompt (editable):
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setComposerText(
                        "Analyze https://z360.biz/platform/ — inbound lead wants a private knowledge base + CRM pipeline sync + calendar booking in 4 weeks, budget $14,000."
                      )
                    }
                    className="block w-full rounded-xl border border-[var(--border-subtle)] bg-white px-4 py-3 text-left text-xs text-[var(--z-ink-700)] hover:border-[var(--z-blue-300)] hover:bg-[var(--z-blue-50)]/50 transition-colors cursor-pointer"
                  >
                    &ldquo;Analyze <strong>https://z360.biz/platform/</strong> — private knowledge base + CRM sync + calendar booking in 4 weeks, budget $14,000.&rdquo;
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setComposerText(
                        "Check https://www.simplepractice.com — multi-location clinic wants 24/7 AI voice intake + write-back to a legacy desktop billing DB with no REST API + HIPAA BAA in 2 weeks, budget $7,500."
                      )
                    }
                    className="block w-full rounded-xl border border-[var(--border-subtle)] bg-white px-4 py-3 text-left text-xs text-[var(--z-ink-700)] hover:border-[var(--z-blue-300)] hover:bg-[var(--z-blue-50)]/50 transition-colors cursor-pointer"
                  >
                    &ldquo;Check <strong>https://www.simplepractice.com</strong> — AI voice intake + legacy desktop DB sync + HIPAA in 2 weeks, budget $7,500.&rdquo;
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* User + Assistant Conversation Messages */}
                {chatMessages.map((m, idx) => (
                  <div
                    key={m.id || idx}
                    className={cn(
                      "flex",
                      m.role === "user" ? "justify-end" : "justify-start"
                    )}
                  >
                    {m.role === "user" ? (
                      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[var(--z-blue-900)] px-4 py-3 text-xs leading-relaxed text-white shadow-xs">
                        <div className="whitespace-pre-wrap">{m.content}</div>
                      </div>
                    ) : (
                      <div className="w-full rounded-2xl border border-[var(--z-blue-100)] bg-white p-5 shadow-xs space-y-4">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--z-blue-900)]">
                          <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--z-blue-50)] text-[var(--z-blue-700)] border border-[var(--z-blue-200)]">
                            <Bot className="h-3.5 w-3.5" />
                          </div>
                          DealDesk Agent
                        </div>
                        <MarkdownView content={m.content} />
                      </div>
                    )}
                  </div>
                ))}

                {/* Collapsible Inline "Working..." Plan & Tool Steps Card */}
                {(streaming ||
                  (activeDeal?.plan_steps && activeDeal.plan_steps.length > 0) ||
                  traceEvents.length > 0) && (
                  <div className="rounded-2xl border border-[var(--z-blue-200)] bg-[var(--z-blue-50)]/60 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setTraceExpanded((v) => !v)}
                      className="flex w-full items-center justify-between px-4 py-3 text-xs font-semibold text-[var(--z-blue-900)] hover:bg-[var(--z-blue-50)] cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        {streaming ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--z-blue-500)]" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        )}
                        <span>
                          {streaming
                            ? "Deep Agent is working..."
                            : `Agent completed · ${traceEvents.length} tool steps${
                                crawl.pages_fetched
                                  ? ` · ${crawl.pages_fetched} pages read`
                                  : ""
                              }`}
                        </span>
                      </div>
                      {traceExpanded ? (
                        <ChevronDown className="h-4 w-4 text-[var(--z-ink-500)]" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-[var(--z-ink-500)]" />
                      )}
                    </button>

                    {traceExpanded && (
                      <div className="border-t border-[var(--z-blue-200)]/70 bg-white/80 px-4 py-3 space-y-3">
                        {activeDeal?.plan_steps &&
                          activeDeal.plan_steps.length > 0 && (
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                              {activeDeal.plan_steps.map((step, i) => (
                                <div
                                  key={i}
                                  className="flex items-center gap-2 text-xs text-[var(--z-ink-700)]"
                                >
                                  {step.status === "completed" ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                  ) : step.status === "in_progress" ? (
                                    <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--z-blue-500)]" />
                                  ) : (
                                    <Circle className="h-3.5 w-3.5 shrink-0 text-[var(--z-ink-300)]" />
                                  )}
                                  <span
                                    className={cn(
                                      step.status === "completed" &&
                                        "text-[var(--z-ink-500)]"
                                    )}
                                  >
                                    {step.content}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                        {traceEvents.length > 0 && (
                          <div className="max-h-48 overflow-y-auto space-y-1 border-t border-[var(--border-subtle)] pt-2">
                            {traceEvents.map((ev, idx) => (
                              <div
                                key={ev.id || idx}
                                className="flex items-start gap-2 text-[11px] text-[var(--z-ink-700)]"
                              >
                                <span className="font-mono text-[10px] font-semibold uppercase text-[var(--z-blue-700)] shrink-0">
                                  [{ev.role}]
                                </span>
                                <span className="truncate">{ev.content}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Inline Guardrail Pause Card */}
                {activeDeal?.status === "awaiting_approval" && (
                  <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/70 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                        <ShieldAlert className="h-4 w-4 text-amber-700" />
                        Guardrail Pause — Choose How to Proceed
                      </div>
                      <Badge tone="amber">Ask for Approval</Badge>
                    </div>
                    <ul className="space-y-1">
                      {activeDeal.approval_reasons.map((r, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2 rounded-lg bg-white/90 px-3 py-1.5 text-xs text-[var(--z-ink-900)] border border-amber-200"
                        >
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                          <span>
                            <strong className="font-mono text-[10px]">
                              [{r.code}]
                            </strong>{" "}
                            {r.message}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <Input
                      id="approval-note"
                      name="approval_note"
                      aria-label="Optional reviewer note"
                      placeholder="Optional note (e.g. 'Keep Phase 1 under budget')"
                      value={approvalNote}
                      onChange={(e) => setApprovalNote(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      {activeDeal.approval_reasons.some((r) =>
                        [
                          "OVER_CLIENT_BUDGET",
                          "TIMELINE_INFEASIBLE",
                          "CUSTOM_UNPRICED_SCOPE",
                          "MARGIN_BELOW_FLOOR",
                          "DISCOUNT_EXCEEDS_AUTO",
                        ].includes(r.code)
                      ) && (
                        <Button
                          size="sm"
                          variant="navy"
                          disabled={streaming}
                          onClick={() => handleResolve("trim_to_budget")}
                        >
                          Trim Scope to Fit
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={streaming}
                        onClick={() => handleResolve("request_clarification")}
                      >
                        Ask Clarification First
                      </Button>
                      <Button
                        size="sm"
                        variant="amber"
                        disabled={streaming}
                        onClick={() => handleResolve("approve_override")}
                      >
                        Approve Override
                      </Button>
                    </div>
                  </div>
                )}

                {/* Downloadable Real Output Files (PDF, DOCX, CSV) + Optional Breakdown */}
                {activeDeal && hasArtifacts && !streaming && (
                  <div className="rounded-2xl border border-[var(--z-blue-200)] bg-white p-4 space-y-3 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--z-blue-900)]">
                        Download Deliverables
                      </span>
                      <div className="flex items-center gap-2 text-xs font-mono text-[var(--z-ink-700)]">
                        {econ.final_price !== undefined && (
                          <span>{formatMoney(econ.final_price)}</span>
                        )}
                        {econ.gross_margin_pct !== undefined && (
                          <Badge
                            tone={
                              econ.gross_margin_pct < 35 ? "red" : "green"
                            }
                          >
                            {econ.gross_margin_pct.toFixed(1)}% margin
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <a
                        href={exportDownloadUrl(activeDeal.id, "pdf")}
                        download
                        className="flex items-center justify-between rounded-xl border border-[var(--z-blue-200)] bg-[var(--z-blue-50)]/70 px-3.5 py-2.5 text-xs font-semibold text-[var(--z-blue-900)] hover:border-[var(--z-blue-500)] hover:bg-[var(--z-blue-50)] transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-rose-600" />
                          Proposal (.pdf)
                        </span>
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      <a
                        href={exportDownloadUrl(activeDeal.id, "docx")}
                        download
                        className="flex items-center justify-between rounded-xl border border-[var(--z-blue-200)] bg-[var(--z-blue-50)]/70 px-3.5 py-2.5 text-xs font-semibold text-[var(--z-blue-900)] hover:border-[var(--z-blue-500)] hover:bg-[var(--z-blue-50)] transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-sky-600" />
                          Proposal (.docx)
                        </span>
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      <a
                        href={exportDownloadUrl(activeDeal.id, "csv")}
                        download
                        className="flex items-center justify-between rounded-xl border border-[var(--z-blue-200)] bg-[var(--z-blue-50)]/70 px-3.5 py-2.5 text-xs font-semibold text-[var(--z-blue-900)] hover:border-[var(--z-blue-500)] hover:bg-[var(--z-blue-50)] transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                          Pricing (.csv)
                        </span>
                        <Download className="h-3.5 w-3.5" />
                      </a>
                    </div>

                    {/* Optional Expandable Grounded Sources & Workspace Artifacts */}
                    <button
                      type="button"
                      onClick={() => setDetailsExpanded((v) => !v)}
                      className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--z-blue-700)] hover:underline cursor-pointer"
                    >
                      {detailsExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                      {detailsExpanded
                        ? "Hide source URLs & raw artifacts"
                        : `Inspect ${crawl.pages_fetched || 0} crawled URLs, custom gaps & ${files.length} workspace files`}
                    </button>

                    {detailsExpanded && (
                      <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3 text-xs">
                        {scope.custom_unpriced_gaps &&
                          scope.custom_unpriced_gaps.length > 0 && (
                            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-900">
                              <strong>Custom / Unpriced Gaps:</strong>{" "}
                              {scope.custom_unpriced_gaps.join(" · ")}
                            </div>
                          )}
                        {crawl.pages && crawl.pages.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[11px] font-semibold text-[var(--z-ink-500)]">
                              Crawled Sources
                            </div>
                            {crawl.pages.map((p, i) => (
                              <div
                                key={i}
                                className="flex items-center justify-between text-[11px]"
                              >
                                <a
                                  href={p.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="truncate font-mono text-[var(--z-blue-700)] hover:underline"
                                >
                                  {p.url}
                                </a>
                                <span className="font-mono text-[10px] text-[var(--z-ink-500)]">
                                  {p.method} · HTTP {p.http_status}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {files.map((f) => (
                          <details
                            key={f.file_path}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--z-off-white)] p-2.5"
                          >
                            <summary className="cursor-pointer font-mono text-[11px] font-semibold text-[var(--z-blue-900)]">
                              {f.file_path}
                            </summary>
                            <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] text-[var(--z-ink-700)]">
                              {f.content}
                            </pre>
                          </details>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {streamError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                    <strong>Notice:</strong> {streamError}
                  </div>
                )}
              </>
            )}
            <div ref={bottomRef} className="h-2" />
          </div>
        </div>

        {/* Sticky Bottom Single Chat Composer */}
        <div className="shrink-0 border-t border-[var(--border-subtle)] bg-white/95 px-4 py-3 sm:px-6">
          <form
            onSubmit={handleSubmitComposer}
            className="mx-auto max-w-3xl space-y-2"
          >
            {!activeDeal && showOptions && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--z-blue-200)] bg-[var(--z-blue-50)]/60 p-3 sm:grid-cols-5">
                <Input
                  id="opt-url"
                  name="prospect_url"
                  placeholder="Website URL"
                  value={optUrl}
                  onChange={(e) => setOptUrl(e.target.value)}
                  className="col-span-2 sm:col-span-2"
                />
                <Input
                  id="opt-budget"
                  name="target_budget"
                  type="number"
                  placeholder="Budget ($)"
                  value={optBudget}
                  onChange={(e) => setOptBudget(e.target.value)}
                />
                <Input
                  id="opt-weeks"
                  name="target_weeks"
                  type="number"
                  placeholder="Weeks"
                  value={optWeeks}
                  onChange={(e) => setOptWeeks(e.target.value)}
                />
                <Input
                  id="opt-discount"
                  name="discount"
                  type="number"
                  placeholder="Discount %"
                  value={optDiscount}
                  onChange={(e) => setOptDiscount(e.target.value)}
                />
              </div>
            )}

            <div className="flex items-end gap-2 rounded-2xl border border-[var(--border-default)] bg-white p-2 shadow-xs focus-within:border-[var(--z-blue-500)] focus-within:ring-2 focus-within:ring-[var(--z-blue-200)]">
              <Textarea
                id="main-chat-input"
                name="message"
                rows={2}
                disabled={streaming}
                placeholder={
                  activeDeal
                    ? "Ask a question, trim scope, change timeline, or say 'regenerate PDF/CSV'..."
                    : "Paste client website URL + what they need (e.g. 'Check https://company.com — AI chat + CRM sync in 4 weeks, budget $12k')..."
                }
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmitComposer();
                  }
                }}
                className="min-h-[44px] max-h-36 resize-none border-0 bg-transparent px-2 py-1.5 text-sm focus:ring-0"
              />
              <div className="flex shrink-0 items-center gap-1.5 pb-0.5">
                {!activeDeal && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowOptions((v) => !v)}
                  >
                    {showOptions ? "Hide Fields" : "+ Fields"}
                  </Button>
                )}
                {!activeDeal && (
                  <select
                    id="autonomy-mode-select"
                    name="autonomy_mode"
                    aria-label="Autonomy mode"
                    value={optAutonomy}
                    onChange={(e) =>
                      setOptAutonomy(
                        e.target.value as "ask_for_approval" | "auto"
                      )
                    }
                    className="hidden sm:block h-8 rounded-lg border border-[var(--border-default)] bg-[var(--z-off-white)] px-2 text-xs text-[var(--z-ink-700)]"
                  >
                    <option value="ask_for_approval">Ask approval</option>
                    <option value="auto">Auto</option>
                  </select>
                )}
                <Button
                  type="submit"
                  size="icon"
                  disabled={streaming || (!composerText.trim() && !optUrl.trim())}
                  aria-label="Send message"
                >
                  {streaming ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>

      <CatalogModal open={catalogOpen} onClose={() => setCatalogOpen(false)} />
    </div>
  );
}
