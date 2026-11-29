import type {
  Deal,
  DealEvent,
  GuardrailRules,
  ServiceItem,
  WorkspaceFile,
} from "./types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

export function exportDownloadUrl(
  dealId: string,
  fmt: "pdf" | "docx" | "csv"
): string {
  return `${API_BASE}/api/deals/${dealId}/export/${fmt}`;
}

export async function apiHealth(): Promise<{
  status: string;
  persistence: string;
  orchestrator_model: string;
  subagent_model: string;
}> {
  const res = await fetch(`${API_BASE}/api/health`, { cache: "no-store" });
  if (!res.ok) throw new Error("Backend unavailable");
  return res.json();
}

export async function fetchDeals(): Promise<Deal[]> {
  const res = await fetch(`${API_BASE}/api/deals`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load deals");
  return res.json();
}

export async function fetchDealDetail(dealId: string): Promise<{
  deal: Deal;
  files: WorkspaceFile[];
  events: DealEvent[];
}> {
  const res = await fetch(`${API_BASE}/api/deals/${dealId}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to load deal details");
  return res.json();
}

export async function createDeal(payload: {
  title: string;
  prospect_name: string;
  prospect_url: string;
  discovery_notes: string;
  target_budget: number | null;
  target_weeks: number | null;
  requested_discount_pct: number;
  autonomy_mode: "ask_for_approval" | "auto";
}): Promise<Deal> {
  const res = await fetch(`${API_BASE}/api/deals`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const raw = await res.text();
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.detail)) {
        const msg = parsed.detail
          .map((d: { loc?: string[]; msg?: string }) => {
            const field = d.loc?.slice(-1)[0] || "field";
            return `${field}: ${d.msg}`;
          })
          .join("; ");
        throw new Error(msg);
      }
      if (typeof parsed?.detail === "string") throw new Error(parsed.detail);
    } catch (e) {
      if (e instanceof Error && e.message !== raw) throw e;
    }
    throw new Error(raw || "Failed to create deal");
  }
  return res.json();
}

export async function deleteDeal(dealId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/deals/${dealId}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("Failed to delete deal");
}

export async function fetchCatalogAndRules(): Promise<{
  services: ServiceItem[];
  rules: GuardrailRules;
}> {
  const res = await fetch(`${API_BASE}/api/catalog`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load catalog");
  return res.json();
}

export async function upsertService(service: ServiceItem): Promise<ServiceItem> {
  const res = await fetch(`${API_BASE}/api/catalog/services`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(service),
  });
  if (!res.ok) throw new Error("Failed to save service");
  return res.json();
}

export async function deleteService(serviceId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/catalog/services/${serviceId}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("Failed to delete service");
}

export async function updateGuardrailRules(
  rules: Partial<GuardrailRules>
): Promise<GuardrailRules> {
  const res = await fetch(`${API_BASE}/api/catalog/rules`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(rules),
  });
  if (!res.ok) throw new Error("Failed to update guardrail rules");
  return res.json();
}

export async function streamPostSse(
  path: string,
  body: unknown | null,
  onEvent: (event: string, data: Record<string, unknown>) => void
): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok || !res.body) {
    const raw = await res.text();
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.detail)) {
        const msg = parsed.detail
          .map((d: { loc?: string[]; msg?: string }) => d.msg || "Invalid input")
          .join(", ");
        throw new Error(msg);
      }
      if (typeof parsed?.detail === "string") throw new Error(parsed.detail);
    } catch (e) {
      if (e instanceof Error && e.message !== raw) throw e;
    }
    throw new Error(raw || `Stream request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() || "";

    for (const block of blocks) {
      if (!block.trim()) continue;
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length > 0) {
        try {
          const parsed = JSON.parse(dataLines.join("\n"));
          onEvent(eventName, parsed);
        } catch {
          // Ignore non-JSON heartbeat pings
        }
      }
    }
  }
}
