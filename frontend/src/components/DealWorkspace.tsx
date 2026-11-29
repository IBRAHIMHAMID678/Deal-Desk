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
  conversation: "bg-sky-400",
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

    // Restore active chat on load / page refresh
    const savedId = typeof window !== "undefined" ? localStorage.getItem("dealdesk_selected_id") : null;
    refreshDealsList().then((list) => {
      const match = savedId && list.some((d) => d.id === savedId) ? savedId : (list.length > 0 ? list[0].id : null);
      if (match) {
        openDeal(match);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedId && (events.length > 0 || streaming)) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [events.length, streaming, selectedId]);

  async function openDeal(id: string) {
    setSelectedId(id);
    if (typeof window !== "undefined") {
      localStorage.setItem("dealdesk_selected_id", id);
    }
    setStreamError("");
    setDetailsExpanded(false);
    try {
      const detail = await fetchDealDetail(id);
      setActiveDeal(detail.deal);
      setFiles(detail.files);
      setEvents(detail.events);
      setTraceExpanded(detail.deal.status === "running");
    } catch {
      // If deal doesn't exist, remove stored id
      if (typeof window !== "undefined") {
        localStorage.removeItem("dealdesk_selected_id");
      }
    }
  }

  function startNewChat() {
    setSelectedId(null);
    if (typeof window !== "undefined") {
      localStorage.removeItem("dealdesk_selected_id");
    }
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
      if (typeof window !== "undefined") {
        localStorage.setItem("dealdesk_selected_id", data.deal_id);
      }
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
        if (typeof window !== "undefined") {
          localStorage.setItem("dealdesk_selected_id", d.id);
        }
      }
      if (Array.isArray(data.files)) setFiles(data.files as WorkspaceFile[]);
    } else if (eventName === "paused" || eventName === "done") {
      if (data.deal) {
        const d = data.deal as Deal;
        setActiveDeal(d);
        setSelectedId(d.id);
        if (typeof window !== "undefined") {
          localStorage.setItem("dealdesk_selected_id", d.id);
        }
      }
      if (Array.isArray(data.files)) setFiles(data.files as WorkspaceFile[]);
      if (Array.isArray(data.events)) setEvents(data.events as DealEvent[]);
      setTraceExpanded(false);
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
          <aside className="fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-[#1e293b] bg-[#0a0f1d] md:static">
          <div className="flex h-14 items-center justify-between px-4 border-b border-[#1e293b]">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#0284c7] to-[#0369a1] text-white font-bold text-xs shadow-xs">
                D
              </div>
              <span className="text-sm font-bold tracking-tight text-[#f8fafc]">
                DealDesk
              </span>
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              className="rounded-lg p-1.5 text-[#94a3b8] hover:bg-[#161f33] cursor-pointer"
              aria-label="Collapse sidebar"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          </div>

          <div className="p-3">
            <Button
              onClick={startNewChat}
              className="w-full justify-start bg-[#0284c7] hover:bg-[#0369a1] text-white border-0"
              size="sm"
            >
              <MessageSquarePlus className="h-4 w-4" />
              New Deal Chat
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto px-3 space-y-1">
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#64748b]">
              Recent Chats ({deals.length})
            </div>
            {deals.length === 0 ? (
              <p className="px-2 py-3 text-xs text-[#64748b]">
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
                        ? "bg-[#161f33] text-[#38bdf8] font-semibold border border-[#1e293b]"
                        : "text-[#94a3b8] hover:bg-[#111827] hover:text-[#f8fafc]"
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
                      className="opacity-0 group-hover:opacity-100 rounded p-1 text-[#64748b] hover:text-rose-400 cursor-pointer"
                      aria-label={`Delete ${d.prospect_name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-[#1e293b] p-3 space-y-2">
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-start border-[#1e293b] bg-[#111827] text-[#cbd5e1] hover:bg-[#161f33]"
              onClick={() => setCatalogOpen(true)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#38bdf8]" />
              Catalog & Rules
            </Button>
            {healthInfo && (
              <div className="flex items-center gap-1.5 px-2 text-[10px] text-[#64748b]">
                <Database className="h-3 w-3 text-[#38bdf8]" />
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
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-[#1e293b] bg-[#0f172a]/90 backdrop-blur-md px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            {!sidebarOpen && (
              <button
                onClick={() => setSidebarOpen(true)}
                className="rounded-lg p-1.5 text-[#94a3b8] hover:bg-[#161f33] cursor-pointer"
                aria-label="Open sidebar"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
            )}
            <span className="truncate text-sm font-semibold text-[#f8fafc]">
              {activeDeal ? activeDeal.title : "New Deal Desk Analysis"}
            </span>
            {activeDeal?.prospect_url && (
              <a
                href={activeDeal.prospect_url}
                target="_blank"
                rel="noreferrer"
                className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[#1e293b] bg-[#161f33] px-2.5 py-0.5 text-[11px] font-medium text-[#38bdf8] hover:border-[#38bdf8]"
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
              /* Clean Minimalist Welcome Screen (Gemini / Codex style) */
              <div className="pt-16 sm:pt-24 text-center space-y-4">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#1e293b] bg-[#111827] px-3.5 py-1 text-xs font-medium text-[#38bdf8] shadow-xs">
                  <Sparkles className="h-3.5 w-3.5" />
                  DealDesk Intelligence
                </div>
                <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#f8fafc]">
                  Where should we start?
                </h1>
                <p className="mx-auto max-w-lg text-sm text-[#94a3b8] leading-relaxed">
                  Scope a client project, inspect live websites, or ask about agency rates.
                </p>

                <div className="mx-auto flex max-w-md flex-wrap justify-center gap-2 pt-4">
                  <button
                    type="button"
                    onClick={() =>
                      setComposerText("Analyze https://z360.biz/platform — private knowledge base + CRM sync in 4 weeks, budget $12,000.")
                    }
                    className="rounded-full border border-[#1e293b] bg-[#111827] px-3.5 py-1.5 text-xs text-[#cbd5e1] hover:border-[#38bdf8] hover:text-[#f8fafc] transition-colors cursor-pointer"
                  >
                    “Scope z360.biz for AI chat + CRM sync”
                  </button>
                  <button
                    type="button"
                    onClick={() => setComposerText("What kind of work do you do and what are your prices?")}
                    className="rounded-full border border-[#1e293b] bg-[#111827] px-3.5 py-1.5 text-xs text-[#cbd5e1] hover:border-[#38bdf8] hover:text-[#f8fafc] transition-colors cursor-pointer"
                  >
                    “What services and rates do you offer?”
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
                      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[#0284c7] px-4 py-3 text-xs leading-relaxed text-white shadow-xs">
                        <div className="whitespace-pre-wrap">{m.content}</div>
                      </div>
                    ) : (
                      <div className="w-full rounded-2xl border border-[#1e293b] bg-[#111827] p-5 shadow-xs space-y-4">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#f8fafc]">
                          <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#161f33] text-[#38bdf8] border border-[#1e293b]">
                            <Bot className="h-3.5 w-3.5" />
                          </div>
                          DealDesk
                        </div>
                        <MarkdownView content={m.content} />

                        {/* Export Buttons attached on demand when user confirms */}
                        {Boolean(m.metadata?.exports && Object.keys(m.metadata.exports).length > 0) && activeDeal && (
                          <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-3 border-t border-[#1e293b]">
                            <a
                              href={exportDownloadUrl(activeDeal.id, "pdf")}
                              download
                              className="flex items-center justify-between rounded-xl border border-[#1e293b] bg-[#161f33] px-3.5 py-2.5 text-xs font-semibold text-[#f8fafc] hover:border-[#38bdf8] transition-colors"
                            >
                              <span className="flex items-center gap-2">
                                <FileText className="h-4 w-4 text-rose-400" />
                                Proposal (.pdf)
                              </span>
                              <Download className="h-3.5 w-3.5 text-[#94a3b8]" />
                            </a>
                            <a
                              href={exportDownloadUrl(activeDeal.id, "docx")}
                              download
                              className="flex items-center justify-between rounded-xl border border-[#1e293b] bg-[#161f33] px-3.5 py-2.5 text-xs font-semibold text-[#f8fafc] hover:border-[#38bdf8] transition-colors"
                            >
                              <span className="flex items-center gap-2">
                                <FileText className="h-4 w-4 text-sky-400" />
                                Proposal (.docx)
                              </span>
                              <Download className="h-3.5 w-3.5 text-[#94a3b8]" />
                            </a>
                            <a
                              href={exportDownloadUrl(activeDeal.id, "csv")}
                              download
                              className="flex items-center justify-between rounded-xl border border-[#1e293b] bg-[#161f33] px-3.5 py-2.5 text-xs font-semibold text-[#f8fafc] hover:border-[#38bdf8] transition-colors"
                            >
                              <span className="flex items-center gap-2">
                                <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                                Pricing (.csv)
                              </span>
                              <Download className="h-3.5 w-3.5 text-[#94a3b8]" />
                            </a>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}

                {/* Claude / Codex Style Thinking & Loading Indicator */}
                {streaming && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl border border-[#1e293b] bg-[#111827] px-4 py-3 shadow-xs">
                      <div className="flex items-center gap-2.5 text-xs text-[#cbd5e1]">
                        <div className="flex h-5 w-5 items-center justify-center rounded-md bg-[#161f33] text-[#38bdf8]">
                          <Bot className="h-3 w-3 animate-pulse" />
                        </div>
                        <span className="font-medium text-[#f8fafc]">DealDesk</span>
                        <div className="flex items-center gap-1 pl-1">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#38bdf8] animate-bounce [animation-delay:-0.3s]" />
                          <span className="h-1.5 w-1.5 rounded-full bg-[#38bdf8] animate-bounce [animation-delay:-0.15s]" />
                          <span className="h-1.5 w-1.5 rounded-full bg-[#38bdf8] animate-bounce" />
                        </div>
                        <span className="text-[11px] text-[#94a3b8]">Thinking...</span>
                      </div>
                    </div>
                  </div>
                )}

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
                  <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-300">
                    <strong className="font-semibold text-rose-200">Notice:</strong> {streamError}
                  </div>
                )}
              </>
            )}
            <div ref={bottomRef} className="h-2" />
          </div>
        </div>

        {/* Sticky Bottom Single Chat Composer */}
        <div className="shrink-0 border-t border-[#1e293b] bg-[#0b0f19]/95 backdrop-blur-md px-4 py-3 sm:px-6">
          <form
            onSubmit={handleSubmitComposer}
            className="mx-auto max-w-3xl space-y-2"
          >
            {!activeDeal && showOptions && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#1e293b] bg-[#111827] p-3 sm:grid-cols-5">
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

            <div className="flex items-end gap-2 rounded-2xl border border-[#1e293b] bg-[#111827] p-2 shadow-xs focus-within:border-[#0284c7] focus-within:ring-1 focus-within:ring-[#0284c7]">
              <Textarea
                id="main-chat-input"
                name="message"
                rows={2}
                disabled={streaming}
                placeholder="Ask for a quote or type a message..."
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmitComposer();
                  }
                }}
                className="min-h-[44px] max-h-36 resize-none border-0 bg-transparent px-2 py-1.5 text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:ring-0"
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
                    className="hidden sm:block h-8 rounded-lg border border-[#1e293b] bg-[#161f33] px-2 text-xs text-[#cbd5e1]"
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
                  className="bg-[#0284c7] hover:bg-[#0369a1] text-white"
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
