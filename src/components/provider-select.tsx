"use client";

import Link from "next/link";
import { Select } from "./select";
import { parse, type State } from "./ui";
import type { ConversationProvider } from "../agents/configured";

export const agentProviders: Record<ConversationProvider, string> = {
  codex: "Codex",
  claude: "Claude Code",
  antigravity: "Antigravity",
};

const orderedProviders: ConversationProvider[] = [
  "codex",
  "claude",
  "antigravity",
];

export function isProviderAvailable(
  agents: State["agents"],
  provider: ConversationProvider,
): boolean {
  const entry = agents.find((agent) => agent.provider === provider);
  if (!entry) return false;
  return entry.status === "available_unverified" || entry.invocation;
}

export function defaultProvider(
  preferences: string | null,
  agents: State["agents"],
): ConversationProvider {
  const preferred = preferences
    ? parse<{ defaultAgent?: string }>(preferences).defaultAgent
    : undefined;
  const isSupported = (
    value: string | undefined,
  ): value is ConversationProvider =>
    value === "codex" || value === "claude" || value === "antigravity";

  if (isSupported(preferred)) {
    if (!agents.length || isProviderAvailable(agents, preferred))
      return preferred;
  }
  const available = orderedProviders.find((provider) =>
    isProviderAvailable(agents, provider),
  );
  if (available) return available;
  return isSupported(preferred) ? preferred : "codex";
}

export function providerAvailabilityNote(
  agents: State["agents"],
  provider: ConversationProvider,
): string | null {
  if (!agents.length) return null;
  const entry = agents.find((agent) => agent.provider === provider);
  if (!entry) return null;
  if (entry.status === "available_unverified" || entry.invocation) return null;
  const anyAvailable = orderedProviders.some((candidate) =>
    isProviderAvailable(agents, candidate),
  );
  const label = agentProviders[provider];
  if (!anyAvailable) {
    return `No supported coding agent CLI (Codex, Claude Code, or Antigravity CLI) was detected on PATH. Install and sign in to one to generate questions, or check Settings.`;
  }
  if (entry.status === "unsupported_interface") {
    return `${label} desktop launcher was found, but Kynetic needs the separate headless CLI on PATH. Choose an available agent or check Settings.`;
  }
  if (entry.status === "unsupported_version") {
    return `${label} (${entry.version || "detected"}) does not match a verified CLI version. Choose another available agent or check Settings.`;
  }
  return `${label} is not installed on PATH. Install it or choose an available agent.`;
}

export function ProviderSelect({
  agents,
  value,
  onChange,
  disabled,
  label = "Coding agent",
}: {
  agents: State["agents"];
  value: ConversationProvider;
  onChange: (provider: ConversationProvider) => void;
  disabled?: boolean;
  label?: string;
}) {
  const note = providerAvailabilityNote(agents, value);
  return (
    <>
      <label>
        {label}
        <Select
          aria-label={label}
          name="provider"
          value={value}
          disabled={disabled}
          onChange={(event) =>
            onChange(event.target.value as ConversationProvider)
          }
        >
          {orderedProviders.map((key) => {
            const entry = agents.find((agent) => agent.provider === key);
            const available =
              !agents.length || isProviderAvailable(agents, key);
            const suffix =
              agents.length && !available
                ? entry?.status === "unsupported_version"
                  ? " (unsupported version)"
                  : " (not installed)"
                : "";
            return (
              <option key={key} value={key}>
                {agentProviders[key]}
                {suffix}
              </option>
            );
          })}
        </Select>
      </label>
      {note && (
        <p className="form-hint" role="status">
          {note} <Link href="/settings">Agent settings</Link>
        </p>
      )}
    </>
  );
}
