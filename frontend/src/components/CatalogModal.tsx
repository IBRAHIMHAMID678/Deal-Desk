"use client";

import React, { useEffect, useState } from "react";
import { X, ShieldCheck, Layers, Check, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Input } from "./ui/primitives";
import {
  deleteService,
  fetchCatalogAndRules,
  updateGuardrailRules,
  upsertService,
} from "@/lib/api";
import type { GuardrailRules, ServiceItem } from "@/lib/types";
import { formatMoney } from "@/lib/utils";

interface CatalogModalProps {
  open: boolean;
  onClose: () => void;
}

export function CatalogModal({ open, onClose }: CatalogModalProps) {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [rules, setRules] = useState<GuardrailRules | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState("");
  const [adding, setAdding] = useState(false);
  const [newSvc, setNewSvc] = useState({
    name: "",
    category: "AI Agents",
    base_hours: "20",
    hourly_cost: "70",
    hourly_bill_rate: "175",
    min_weeks: "2",
    exclusions: "",
  });

  useEffect(() => {
    if (!open) return;
    fetchCatalogAndRules()
      .then((res) => {
        setServices(res.services);
        setRules(res.rules);
      })
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSaveRules(e: React.FormEvent) {
    e.preventDefault();
    if (!rules) return;
    setSaving(true);
    try {
      const updated = await updateGuardrailRules(rules);
      setRules(updated);
      setSavedToast("Guardrail policy saved.");
      setTimeout(() => setSavedToast(""), 2500);
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateRate(svc: ServiceItem, billRate: number) {
    const updated = await upsertService({ ...svc, hourly_bill_rate: billRate });
    setServices((prev) => prev.map((s) => (s.id === svc.id ? updated : s)));
    setSavedToast(`Updated ${svc.name} bill rate.`);
    setTimeout(() => setSavedToast(""), 2000);
  }

  async function handleAddService(e: React.FormEvent) {
    e.preventDefault();
    if (!newSvc.name.trim()) return;
    const slug =
      "svc-" +
      newSvc.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 32);
    const created = await upsertService({
      id: slug,
      name: newSvc.name.trim(),
      category: newSvc.category.trim() || "Custom",
      base_hours: Number(newSvc.base_hours || 20),
      hourly_cost: Number(newSvc.hourly_cost || 70),
      hourly_bill_rate: Number(newSvc.hourly_bill_rate || 175),
      min_weeks: Number(newSvc.min_weeks || 2),
      requires_compliance: [],
      prerequisites: [],
      exclusions: newSvc.exclusions
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      deliverables: [newSvc.name.trim()],
      active: true,
    });
    setServices((prev) => [...prev.filter((s) => s.id !== created.id), created]);
    setNewSvc({
      name: "",
      category: "AI Agents",
      base_hours: "20",
      hourly_cost: "70",
      hourly_bill_rate: "175",
      min_weeks: "2",
      exclusions: "",
    });
    setAdding(false);
    setSavedToast(`Added ${created.name} to database catalog.`);
    setTimeout(() => setSavedToast(""), 2500);
  }

  async function handleDeleteSvc(id: string) {
    await deleteService(id);
    setServices((prev) => prev.filter((s) => s.id !== id));
    setSavedToast("Service removed from catalog.");
    setTimeout(() => setSavedToast(""), 2000);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[3px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="catalog-modal-title"
    >
      <div
        className="z-enter flex max-h-[88vh] w-full max-w-4xl flex-col rounded-2xl border border-[#1e293b] bg-[#111827] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#1e293b] px-6 py-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--z-blue-700)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Live Database Settings
            </div>
            <h2
              id="catalog-modal-title"
              className="mt-0.5 text-lg font-semibold text-[var(--z-ink-900)]"
            >
              Service Catalog & Guardrail Rules
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--z-ink-500)] hover:bg-[var(--z-ink-100)] cursor-pointer"
            aria-label="Close catalog modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-6">
          {savedToast && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
              <Check className="h-4 w-4" />
              {savedToast}
            </div>
          )}

          {rules && (
            <form
              onSubmit={handleSaveRules}
              className="z360-soft-panel p-4 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[var(--z-blue-900)]">
                  Guardrail Thresholds (Trigger &ldquo;Ask for Approval&rdquo;)
                </h3>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? "Saving..." : "Save Policy"}
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="rule-min-margin"
                    className="mb-1 block text-xs font-medium text-[var(--z-ink-700)]"
                  >
                    Minimum Gross Margin Floor (%)
                  </label>
                  <Input
                    id="rule-min-margin"
                    name="min_gross_margin_pct"
                    type="number"
                    min={0}
                    max={95}
                    value={rules.min_gross_margin_pct}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        min_gross_margin_pct: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div>
                  <label
                    htmlFor="rule-max-discount"
                    className="mb-1 block text-xs font-medium text-[var(--z-ink-700)]"
                  >
                    Max Auto-Approved Discount (%)
                  </label>
                  <Input
                    id="rule-max-discount"
                    name="max_auto_discount_pct"
                    type="number"
                    min={0}
                    max={100}
                    value={rules.max_auto_discount_pct}
                    onChange={(e) =>
                      setRules({
                        ...rules,
                        max_auto_discount_pct: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
                {[
                  ["require_approval_on_custom_gap", "Pause on Custom Gaps"],
                  ["require_approval_on_timeline_risk", "Pause on Timeline Risk"],
                  ["require_approval_on_compliance", "Pause on Compliance"],
                  ["require_approval_on_blocked_site", "Pause on Blocked Site"],
                ].map(([key, label]) => (
                  <label
                    key={key}
                    htmlFor={`rule-${key}`}
                    className="flex items-center gap-2 rounded-lg border border-[#27272a] bg-[#18181b] px-2.5 py-2 cursor-pointer hover:border-[#3f3f46] transition-colors"
                  >
                    <input
                      id={`rule-${key}`}
                      name={key}
                      type="checkbox"
                      checked={Boolean(rules[key as keyof GuardrailRules])}
                      onChange={(e) =>
                        setRules({ ...rules, [key]: e.target.checked })
                      }
                      className="accent-emerald-500"
                    />
                    <span className="text-[#e4e4e7]">{label}</span>
                  </label>
                ))}
              </div>
            </form>
          )}

          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[var(--z-blue-700)]" />
                <h3 className="text-sm font-semibold text-[var(--z-ink-900)]">
                  Service Catalog ({services.length})
                </h3>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAdding((v) => !v)}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Service
              </Button>
            </div>

            {adding && (
              <form
                onSubmit={handleAddService}
                className="mb-4 rounded-xl border border-[var(--z-blue-200)] bg-[var(--z-blue-50)]/60 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="new-svc-name" className="mb-1 block text-[11px] font-medium text-[var(--z-ink-700)]">
                      Service Name *
                    </label>
                    <Input
                      id="new-svc-name"
                      name="new_svc_name"
                      required
                      placeholder="e.g. RAG Knowledge Audit"
                      value={newSvc.name}
                      onChange={(e) =>
                        setNewSvc({ ...newSvc, name: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="new-svc-cat" className="mb-1 block text-[11px] font-medium text-[var(--z-ink-700)]">
                      Category
                    </label>
                    <Input
                      id="new-svc-cat"
                      name="new_svc_cat"
                      placeholder="e.g. AI Agents"
                      value={newSvc.category}
                      onChange={(e) =>
                        setNewSvc({ ...newSvc, category: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="new-svc-excl" className="mb-1 block text-[11px] font-medium text-[var(--z-ink-700)]">
                      Exclusions (comma-separated)
                    </label>
                    <Input
                      id="new-svc-excl"
                      name="new_svc_excl"
                      placeholder="e.g. Legacy desktop EHR"
                      value={newSvc.exclusions}
                      onChange={(e) =>
                        setNewSvc({ ...newSvc, exclusions: e.target.value })
                      }
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label htmlFor="new-svc-hours" className="mb-1 block text-[11px] font-medium text-[var(--z-ink-700)]">
                      Base Hours
                    </label>
                    <Input
                      id="new-svc-hours"
                      name="new_svc_hours"
                      type="number"
                      min={1}
                      value={newSvc.base_hours}
                      onChange={(e) =>
                        setNewSvc({ ...newSvc, base_hours: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="new-svc-cost" className="mb-1 block text-[11px] font-medium text-[var(--z-ink-700)]">
                      Cost / Hr ($)
                    </label>
                    <Input
                      id="new-svc-cost"
                      name="new_svc_cost"
                      type="number"
                      min={0}
                      value={newSvc.hourly_cost}
                      onChange={(e) =>
                        setNewSvc({ ...newSvc, hourly_cost: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="new-svc-rate" className="mb-1 block text-[11px] font-medium text-[var(--z-ink-700)]">
                      Bill / Hr ($)
                    </label>
                    <Input
                      id="new-svc-rate"
                      name="new_svc_rate"
                      type="number"
                      min={1}
                      value={newSvc.hourly_bill_rate}
                      onChange={(e) =>
                        setNewSvc({ ...newSvc, hourly_bill_rate: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="new-svc-weeks" className="mb-1 block text-[11px] font-medium text-[var(--z-ink-700)]">
                      Min Weeks
                    </label>
                    <Input
                      id="new-svc-weeks"
                      name="new_svc_weeks"
                      type="number"
                      min={1}
                      value={newSvc.min_weeks}
                      onChange={(e) =>
                        setNewSvc({ ...newSvc, min_weeks: e.target.value })
                      }
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setAdding(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm">
                    Save Module
                  </Button>
                </div>
              </form>
            )}

            <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--z-ink-100)]/60 text-[var(--z-ink-700)]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Service & ID</th>
                    <th className="px-3 py-2.5 font-semibold">Hours</th>
                    <th className="px-3 py-2.5 font-semibold">Cost / Hr</th>
                    <th className="px-3 py-2.5 font-semibold">Bill / Hr</th>
                    <th className="px-3 py-2.5 font-semibold">Min Wks</th>
                    <th className="px-3 py-2.5 font-semibold">Base Price</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272a] bg-[#121214]">
                  {services.map((s) => (
                    <tr key={s.id} className="hover:bg-[#18181b] transition-colors">
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-[#fafafa]">
                          {s.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <code className="font-mono text-[10px] text-[#a1a1aa]">
                            {s.id}
                          </code>
                          <Badge tone="blue">{s.category}</Badge>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#e4e4e7]">{s.base_hours}h</td>
                      <td className="px-3 py-2.5 font-mono text-[#a1a1aa]">
                        ${s.hourly_cost}
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          id={`rate-${s.id}`}
                          name={`rate-${s.id}`}
                          aria-label={`Bill rate for ${s.name}`}
                          type="number"
                          className="w-20 rounded-md border border-[#27272a] bg-[#18181b] px-2 py-1 font-mono text-xs text-[#fafafa] focus:border-emerald-500 focus:outline-none"
                          defaultValue={s.hourly_bill_rate}
                          onBlur={(e) => {
                            const val = Number(e.target.value);
                            if (val > 0 && val !== s.hourly_bill_rate) {
                              handleUpdateRate(s, val);
                            }
                          }}
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#e4e4e7]">{s.min_weeks}w</td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-emerald-400">
                        {formatMoney(s.base_hours * s.hourly_bill_rate)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          onClick={() => handleDeleteSvc(s.id)}
                          className="rounded p-1 text-[var(--z-ink-300)] hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          aria-label={`Delete ${s.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
