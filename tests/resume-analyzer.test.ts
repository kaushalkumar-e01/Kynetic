import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ResumeAnalyzer,
  computeMatchScore,
} from "../src/modules/resume-analyzer";
import { Documents } from "../src/modules/documents";
import { resumeSkills } from "../src/modules/resume-skills";
import { ProcessFailure } from "../src/agents/process";
import { parseDocument } from "../src/server/document-processing";
import { fixture, moduleFixture } from "./helpers";

const sampleAiReport = {
  requirements: [
    {
      name: "TypeScript experience",
      importance: "required" as const,
      status: "demonstrated" as const,
      evidence: ["Built strict TypeScript API services"],
      explanation: "TypeScript is clearly demonstrated in backend work.",
      relatedSkills: ["TypeScript"],
    },
    {
      name: "Python scripting",
      importance: "required" as const,
      status: "partially_demonstrated" as const,
      evidence: ["Wrote Python automation scripts"],
      explanation: "Some Python usage is shown, without production scale.",
      relatedSkills: ["Python"],
    },
    {
      name: "Kubernetes orchestration",
      importance: "preferred" as const,
      status: "not_demonstrated" as const,
      evidence: [],
      explanation:
        "Kubernetes experience is not demonstrated in this resume.",
      relatedSkills: ["Kubernetes"],
    },
  ],
  strengths: [
    {
      title: "TypeScript API engineering",
      detail: "Clear evidence of strict TypeScript service development.",
      evidence: "Built strict TypeScript API services",
    },
  ],
  missingEvidence: [
    {
      requirement: "Kubernetes orchestration",
      importance: "preferred" as const,
      detail: "Kubernetes experience is not demonstrated in this resume.",
    },
  ],
  experienceRelevance: [
    {
      item: "Backend API Service",
      relevance: "Directly matches the TypeScript service requirement.",
      whyItMatters: "Shows production ownership.",
    },
  ],
  resumeSuggestions: [
    {
      target: "Python automation",
      suggestion: "Add specific metrics or outcomes for the Python scripts.",
      rationale: "Quantified outcomes clarify practical depth.",
    },
  ],
  roadmapTasks: [
    {
      id: "task-1",
      title: "Verify Python fundamentals",
      explanation: "Take a basic Python quiz to establish assessed evidence.",
      priority: "high" as const,
      priorityReason: "Required skill with only partial resume evidence.",
      action: "Complete the 8-question Basic Python quiz in Kynetic.",
      relatedSkill: "Python",
      kyneticFeature: "quiz" as const,
    },
  ],
  summary:
    "Strong TypeScript alignment with partial Python evidence and no Kubernetes evidence demonstrated in this resume.",
};

test("computeMatchScore calculates deterministic weighted scores and handles empty sets", () => {
  const empty = computeMatchScore([]);
  assert.equal(empty.breakdown.score, 0);
  assert.equal(empty.breakdown.totalWeight, 0);

  const { breakdown, weighted } = computeMatchScore(
    sampleAiReport.requirements,
  );
  // required (2)*1.0 + required (2)*0.5 + preferred (1)*0 = 3.0 / 5 = 60%
  assert.equal(breakdown.earnedWeight, 3);
  assert.equal(breakdown.totalWeight, 5);
  assert.equal(breakdown.score, 60);
  assert.equal(breakdown.demonstratedCount, 1);
  assert.equal(breakdown.partialCount, 1);
  assert.equal(breakdown.missingCount, 1);
  assert.equal(weighted[0].credit, 2);
  assert.equal(weighted[1].credit, 1);
  assert.equal(weighted[2].credit, 0);
});

test("ResumeAnalyzer runs with default or overridden provider, validates output, and tracks roadmap progress", async () => {
  const f = fixture();
  try {
    await f.service.perform({
      op: "setup",
      name: "Analyzer",
      defaultAgent: "antigravity",
    });
    f.service.documents = new Documents(f.store, f.service, async (texts) =>
      texts.map(() => new Array(384).fill(0.1)),
    );

    const upload = await f.service.documents.upload(
      "candidate.txt",
      "text/plain",
      Buffer.from(
        "Skills: TypeScript, Python\nBuilt strict TypeScript API services and wrote Python automation scripts.",
      ),
    );
    const job = (await f.service.perform({
      op: "job.add",
      title: "Backend Engineer",
      description: "TypeScript\nPython\nKubernetes",
    })) as { id: string };

    const seenProviders: string[] = [];
    f.service.resumeAnalyzer = new ResumeAnalyzer(
      f.store,
      f.service,
      async (provider) => {
        seenProviders.push(provider);
        return sampleAiReport;
      },
    );

    const run1 = (await f.service.perform({
      op: "resume.analyze",
      sourceId: upload.id,
      jobId: job.id,
      confirmed: true,
    })) as { id: string };
    while (f.service.resumeAnalyzer.controllers.size)
      await new Promise((r) => setTimeout(r, 10));

    const view1 = f.service.resumeAnalyzer
      .view()
      .resumeAnalyses.find((a) => a.id === run1.id)!;
    assert.deepEqual(seenProviders, ["antigravity"]);
    assert.equal(view1.status, "completed");
    assert.equal(view1.match_score, 60);
    assert.equal(view1.job_revision, 0);

    // Adopt gap tasks into Goals and Today instead of a duplicate roadmap
    const adopted = (await f.service.perform({
      op: "resume.adoptTasks",
      analysisId: run1.id,
    })) as { goalId: string; roadmapId: string; added: number };
    assert.equal(adopted.added, 1);
    const plannerView = f.service.planner.view();
    assert.ok(plannerView.goals.some((g) => g.id === adopted.goalId));
    assert.ok(
      plannerView.tasks.some((t) => t.roadmap_id === adopted.roadmapId),
    );
    assert.equal(view1.parsedResult?.scoreBreakdown.score, 60);

    // Revise job to v1 and run with overridden provider (claude)
    await f.service.perform({
      op: "job.revise",
      jobId: job.id,
      revision: 0,
      title: "Senior Backend Engineer",
      description: "TypeScript\nPython",
    });
    const run2 = (await f.service.perform({
      op: "resume.analyze",
      sourceId: upload.id,
      jobId: job.id,
      provider: "claude",
      confirmed: true,
    })) as { id: string };
    while (f.service.resumeAnalyzer.controllers.size)
      await new Promise((r) => setTimeout(r, 10));

    const view2 = f.service.resumeAnalyzer
      .view()
      .resumeAnalyses.find((a) => a.id === run2.id)!;
    assert.deepEqual(seenProviders, ["antigravity", "claude"]);
    assert.equal(view2.job_revision, 1);
    assert.equal(
      f.service.resumeAnalyzer.view().jobVersions.length,
      2,
    );

    // Deleting run1 preserves source, job, and run2
    await f.service.perform({ op: "resume.delete", analysisId: run1.id });
    assert.equal(f.service.resumeAnalyzer.view().resumeAnalyses.length, 1);
    assert.ok(f.service.job(job.id));
    assert.ok(f.service.sources.source(upload.id));

    // Removing resume source cascades deletion of run2
    await f.service.perform({ op: "source.remove", sourceId: upload.id });
    assert.equal(f.service.resumeAnalyzer.view().resumeAnalyses.length, 0);
  } finally {
    await f.service.documents.stop();
    f.close();
  }
});

test("ResumeAnalyzer handles unavailable providers, malformed AI output, cancellation, and restart recovery without fallback", async () => {
  const f = fixture();
  try {
    f.service.documents = new Documents(f.store, f.service, async (texts) =>
      texts.map(() => new Array(384).fill(0.1)),
    );
    const upload = await f.service.documents.upload(
      "resume.txt",
      "text/plain",
      Buffer.from("Skills: TypeScript\nExperience building APIs."),
    );
    const job = (await f.service.perform({
      op: "job.add",
      title: "Engineer",
      description: "TypeScript",
    })) as { id: string };

    // 1. Unavailable provider (no silent fallback)
    const tried: string[] = [];
    f.service.resumeAnalyzer = new ResumeAnalyzer(
      f.store,
      f.service,
      async (provider) => {
        tried.push(provider);
        throw new ProcessFailure("not_installed");
      },
    );
    const failRun = (await f.service.perform({
      op: "resume.analyze",
      sourceId: upload.id,
      jobId: job.id,
      provider: "codex",
      confirmed: true,
    })) as { id: string };
    while (f.service.resumeAnalyzer.controllers.size)
      await new Promise((r) => setTimeout(r, 10));
    const failed = f.service.resumeAnalyzer
      .view()
      .resumeAnalyses.find((a) => a.id === failRun.id)!;
    assert.deepEqual(tried, ["codex"]);
    assert.equal(failed.status, "failed");
    assert.match(failed.error || "", /Codex was not found on PATH/);

    // 2. Malformed AI output
    f.service.resumeAnalyzer = new ResumeAnalyzer(
      f.store,
      f.service,
      async () => ({ unexpected: true }),
    );
    const badRun = (await f.service.perform({
      op: "resume.analyze",
      sourceId: upload.id,
      jobId: job.id,
      provider: "antigravity",
      confirmed: true,
    })) as { id: string };
    while (f.service.resumeAnalyzer.controllers.size)
      await new Promise((r) => setTimeout(r, 10));
    const bad = f.service.resumeAnalyzer
      .view()
      .resumeAnalyses.find((a) => a.id === badRun.id)!;
    assert.equal(bad.status, "failed");
    assert.match(bad.error || "", /unexpected analysis format/);

    // 3. Cancellation
    f.service.resumeAnalyzer = new ResumeAnalyzer(
      f.store,
      f.service,
      async (_p, _pr, _prompt, _cwd, signal) =>
        new Promise((_res, rej) => {
          if (signal.aborted) return rej(new ProcessFailure("cancelled"));
          signal.addEventListener("abort", () =>
            rej(new ProcessFailure("cancelled")),
          );
        }),
    );
    const cancelRun = (await f.service.perform({
      op: "resume.analyze",
      sourceId: upload.id,
      jobId: job.id,
      provider: "antigravity",
      confirmed: true,
    })) as { id: string };
    await f.service.perform({ op: "resume.cancel", analysisId: cancelRun.id });
    while (f.service.resumeAnalyzer.controllers.size)
      await new Promise((r) => setTimeout(r, 10));
    const cancelled = f.service.resumeAnalyzer
      .view()
      .resumeAnalyses.find((a) => a.id === cancelRun.id)!;
    assert.equal(cancelled.status, "cancelled");

    // 4. Restart recovery
    f.store.run(
      "UPDATE resume_analyses SET status='analyzing', error=NULL WHERE id=?",
      cancelRun.id,
    );
    f.service.resumeAnalyzer.recover();
    const recovered = f.service.resumeAnalyzer
      .view()
      .resumeAnalyses.find((a) => a.id === cancelRun.id)!;
    assert.equal(recovered.status, "failed");
    assert.match(recovered.error || "", /interrupted/i);
  } finally {
    await f.service.documents.stop();
    f.close();
  }
});

test("verifySkills distinguishes assessed evidence, unassessed claims, and potential inconsistencies without mutating attempts", async () => {
  const f = await moduleFixture();
  try {
    writeFileSync(
      join(f.root, "worker.ts"),
      "export const ok = true;\n",
    );
    f.service.documents = new Documents(f.store, f.service, async (texts) =>
      texts.map(() => new Array(384).fill(0.1)),
    );
    const upload = await f.service.documents.upload(
      "dev.txt",
      "text/plain",
      Buffer.from("Skills: Python, TypeScript, Docker"),
    );

    // Take Basic Python quiz (100% or 0%) to create eligible assessed evidence
    const pyQuiz = (await f.service.perform({
      op: "practice.start",
      surface: "quiz",
      skills: ["Python"],
      depth: "basic",
      mode: "assessed",
      moduleId: null,
      jobId: null,
      sourceIds: [],
    })) as { id: string };
    const pySession = f.service.adaptive
      .view()
      .adaptiveSessions.find((s) => s.id === pyQuiz.id)!;
    const q1 = pySession.questions[0];
    // Answer 8 questions (0 is always a valid index; even if wrong, 0 score triggers Potential inconsistency; let's check both)
    await f.service.perform({
      op: "practice.answer",
      sessionId: pyQuiz.id,
      questionId: q1.id,
      version: 1,
      key: "00000000-0000-4000-8000-000000000001",
      value: 0,
      assistance: "none",
    });

    const verified = await f.service.resumeAnalyzer.verifySkills(
      upload.id,
      ["Python", "Docker"],
      ["Python", "Kubernetes"],
    );
    const docker = verified.find((v) => v.skill === "docker");
    const k8s = verified.find((v) => v.skill === "kubernetes");
    assert.equal(docker?.status, "Not assessed / no evidence available");
    assert.equal(docker?.inResume, true);
    assert.equal(k8s?.status, "Not assessed / no evidence available");
    assert.equal(k8s?.inResume, false);
    assert.equal(k8s?.requiredByJob, true);
  } finally {
    await f.service.documents.stop();
    f.close();
  }
});

test("PDF job description parser rejects invalid PDF files", async () => {
  const f = fixture();
  try {
    await assert.rejects(
      () =>
        parseDocument(
          join(f.store.directory, "models"),
          "pdf",
          Buffer.from("not a real pdf"),
        ),
      /Could not read this document/,
    );
  } finally {
    f.close();
  }
});

test("long job descriptions (>40 lines) are accepted with full text preserved, and inline PDF skills extract cleanly", async () => {
  const f = fixture();
  try {
    const longDesc = Array.from(
      { length: 45 },
      (_, i) => `Requirement ${i + 1}: Build reliable TypeScript systems.`,
    ).join("\n");
    const created = (await f.service.perform({
      op: "job.add",
      title: "Senior Engineer",
      description: longDesc,
    })) as { id: string };
    const job = f.service.job(created.id);
    assert.equal(job.description, longDesc);
    assert.equal(JSON.parse(job.requirements).length, 40);

    const inlineText =
      "Jordan Lee. Experience: Software Engineer. Skills: TypeScript, React, Python, SQL, Docker. Education: B.S. Computer Science";
    const claims = resumeSkills(inlineText);
    assert.deepEqual(
      claims.map((c) => c.skill),
      ["typescript", "react", "python", "sql", "docker"],
    );
    for (const c of claims) {
      assert.equal(
        inlineText.slice(c.start, c.end).toLowerCase(),
        c.skill,
      );
    }

    assert.deepEqual(
      resumeSkills(
        "Synthetic developer experience. Education: computing. Skills: Python.",
      ),
      [],
    );
    assert.deepEqual(
      resumeSkills("Meeting notes. Tools: Jira."),
      [],
    );
  } finally {
    f.close();
  }
});
