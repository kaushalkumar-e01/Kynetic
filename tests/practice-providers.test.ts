import test from "node:test";
import assert from "node:assert/strict";
import { Adaptive } from "../src/modules/adaptive";
import { operations } from "../src/modules/contracts";
import { configuredArgs } from "../src/agents/configured";
import { extractPayload, Gateway } from "../src/agents/gateway";
import { ProcessFailure } from "../src/agents/process";
import { fixture } from "./helpers";

test("contracts allow antigravity, codex, and claude in setup and practice.start", () => {
  const setup = operations.parse({
    op: "setup",
    name: "Kynetic",
    defaultAgent: "antigravity",
  });
  assert.equal(setup.op, "setup");

  for (const provider of ["antigravity", "codex", "claude"] as const) {
    const start = operations.parse({
      op: "practice.start",
      surface: "quiz",
      provider,
      skills: ["TypeScript"],
      depth: "basic",
      mode: "practice",
      moduleId: null,
      jobId: null,
      sourceIds: [],
    });
    assert.equal(start.op, "practice.start");
    assert.equal(start.provider, provider);
  }
});

test("Quiz and Interview pass the selected provider through to generation", async () => {
  const f = fixture();
  try {
    const seen: string[] = [];
    f.service.adaptive = new Adaptive(f.store, f.service, async (provider) => {
      seen.push(provider);
      if (seen.length === 1) {
        return {
          items: [
            {
              prompt:
                "Which TypeScript feature narrows a union using a shared literal property?",
              options: [
                "Discriminated union",
                "Any cast",
                "Global variable",
                "Default export",
              ],
              correct: 0,
              explanation:
                "A shared literal tag lets TypeScript narrow each branch.",
            },
          ],
        };
      }
      return {
        skill: "typescript",
        depth: "basic",
        prompt: "Explain how discriminated unions help avoid runtime checks.",
        criterion: "Explain literal tag narrowing.",
        expectedPoints: ["Shared literal tag", "Exhaustive switch"],
        reason: "Assess TypeScript narrowing.",
      };
    });

    const quiz = (await f.service.perform({
      op: "practice.start",
      surface: "quiz",
      quizFormat: "choice",
      provider: "antigravity",
      skills: ["TypeScript"],
      depth: "basic",
      mode: "practice",
      questionCount: 1,
      moduleId: null,
      jobId: null,
      sourceIds: [],
    })) as { id: string };
    while (f.service.adaptive.controllers.size)
      await new Promise((resolve) => setTimeout(resolve, 5));

    const quizView = f.service.adaptive
      .view()
      .adaptiveSessions.find((s) => s.id === quiz.id)!;
    assert.equal(quizView.status, "active", quizView.state.error);
    assert.equal(quizView.state.provider, "antigravity");
    assert.equal(quizView.questions.length, 1);

    const interview = (await f.service.perform({
      op: "practice.start",
      surface: "interview",
      provider: "claude",
      skills: ["TypeScript"],
      depth: "basic",
      mode: "practice",
      moduleId: null,
      jobId: null,
      sourceIds: [],
    })) as { id: string };
    while (f.service.adaptive.controllers.size)
      await new Promise((resolve) => setTimeout(resolve, 5));

    const interviewView = f.service.adaptive
      .view()
      .adaptiveSessions.find((s) => s.id === interview.id)!;
    assert.equal(interviewView.status, "active", interviewView.state.error);
    assert.equal(interviewView.state.provider, "claude");
    assert.equal(interviewView.questions.length, 1);
    assert.deepEqual(seen, ["antigravity", "claude"]);
  } finally {
    f.close();
  }
});

test("Adaptive uses setup defaultAgent when practice.start omits provider and reports clear not_installed errors without fallback", async () => {
  const f = fixture();
  try {
    await f.service.perform({
      op: "setup",
      name: "Kynetic",
      defaultAgent: "antigravity",
    });

    const invoked: string[] = [];
    f.service.adaptive = new Adaptive(f.store, f.service, async (provider) => {
      invoked.push(provider);
      throw new ProcessFailure("not_installed");
    });

    const quiz = (await f.service.perform({
      op: "practice.start",
      surface: "quiz",
      quizFormat: "choice",
      skills: ["TypeScript"],
      depth: "basic",
      mode: "practice",
      questionCount: 1,
      moduleId: null,
      jobId: null,
      sourceIds: [],
    })) as { id: string };
    while (f.service.adaptive.controllers.size)
      await new Promise((resolve) => setTimeout(resolve, 5));

    const quizView = f.service.adaptive
      .view()
      .adaptiveSessions.find((s) => s.id === quiz.id)!;
    assert.deepEqual(invoked, ["antigravity"]);
    assert.equal(quizView.status, "generation_failed");
    assert.match(
      quizView.state.error || "",
      /Antigravity CLI \(agy\) was not found on PATH/,
    );

    const interview = (await f.service.perform({
      op: "practice.start",
      surface: "interview",
      provider: "codex",
      skills: ["TypeScript"],
      depth: "basic",
      mode: "practice",
      moduleId: null,
      jobId: null,
      sourceIds: [],
    })) as { id: string };
    while (f.service.adaptive.controllers.size)
      await new Promise((resolve) => setTimeout(resolve, 5));

    const interviewView = f.service.adaptive
      .view()
      .adaptiveSessions.find((s) => s.id === interview.id)!;
    assert.deepEqual(invoked, ["antigravity", "codex"]);
    assert.equal(interviewView.status, "generation_failed");
    assert.match(
      interviewView.state.error || "",
      /Codex was not found on PATH/,
    );
  } finally {
    f.close();
  }
});

test("Antigravity adapter keeps strict sandboxed tool denials and parses JSON result payloads", () => {
  const args = configuredArgs("antigravity", "");
  assert.ok(args.includes("--sandbox"));
  assert.ok(args.includes("--disable-slash-commands"));
  const settings = JSON.parse(args[args.indexOf("--settings") + 1]) as {
    toolPermission: string;
    allowNonWorkspaceAccess: boolean;
    permissions: { deny: string[] };
  };
  assert.equal(settings.toolPermission, "strict");
  assert.equal(settings.allowNonWorkspaceAccess, false);
  assert.ok(settings.permissions.deny.includes("command(*)"));

  const parsed = extractPayload(
    "antigravity",
    JSON.stringify({
      event: "result",
      result: { status: "SUCCESS", response: JSON.stringify({ items: [] }) },
    }),
  );
  assert.deepEqual(parsed, { items: [] });
});

test("Gateway.discover reports all four providers and can be cleanly stopped", async () => {
  const f = fixture();
  try {
    const gateway = new Gateway(f.store, f.service);
    const statuses = await gateway.discover();
    assert.deepEqual(
      statuses.map((s) => s.provider),
      ["codex", "claude", "opencode", "antigravity"],
    );
    await gateway.stop();
  } finally {
    f.close();
  }
});
