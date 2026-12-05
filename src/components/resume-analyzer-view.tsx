"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ActionForm,
  Empty,
  Icon,
  Modal,
  PageHeader,
  Tabs,
  stamp,
  useWorkspace,
  value,
} from "./ui";
import { Select } from "./select";
import { DocumentUpload } from "./document-views";
import { ProviderSelect, agentProviders, defaultProvider } from "./provider-select";
import { Progress } from "./tracking-views";
import type { ConversationProvider } from "../agents/configured";
import type {
  AnalysisStatus,
  ResumeAnalysisResult,
  RoadmapTaskStatus,
} from "../modules/resume-analyzer";

const stageLabels: Record<AnalysisStatus, string> = {
  preparing: "Preparing documents…",
  extracting: "Extracting requirements…",
  analyzing: "Analyzing resume evidence…",
  verifying: "Checking Kynetic skill evidence…",
  roadmap: "Generating roadmap…",
  saving: "Saving report…",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

const statusLabels = {
  demonstrated: "Demonstrated",
  partially_demonstrated: "Partially demonstrated",
  not_demonstrated: "Not demonstrated",
} as const;

const roadmapStatusLabels: Record<RoadmapTaskStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  completed: "Completed",
};

const featureRoutes: Record<string, { href: string; label: string }> = {
  skills: { href: "/skills", label: "Open Skills" },
  quiz: { href: "/quiz", label: "Practice Quiz" },
  interview: { href: "/interview", label: "Practice Interview" },
  projects: { href: "/projects", label: "Open Projects" },
  goals: { href: "/roadmaps", label: "Open Goals" },
  documents: { href: "/resources", label: "Open Documents" },
};

function RequirementDonutChart({
  demonstrated,
  partial,
  missing,
}: {
  demonstrated: number;
  partial: number;
  missing: number;
}) {
  const total = demonstrated + partial + missing;
  const r = 44;
  const c = 2 * Math.PI * r;
  const dLen = total ? (demonstrated / total) * c : 0;
  const pLen = total ? (partial / total) * c : 0;
  const mLen = total ? (missing / total) * c : 0;

  return (
    <div className="ra-chart-card">
      <h3>Requirement distribution</h3>
      <div className="ra-donut-wrap">
        <svg
          width="116"
          height="116"
          viewBox="0 0 116 116"
          role="img"
          aria-label={`Requirement distribution: ${demonstrated} demonstrated, ${partial} partially demonstrated, ${missing} not demonstrated`}
        >
          <circle
            cx="58"
            cy="58"
            r={r}
            fill="none"
            stroke="var(--line)"
            strokeWidth="12"
          />
          {total > 0 && (
            <>
              <circle
                cx="58"
                cy="58"
                r={r}
                fill="none"
                stroke="#aaa6ff"
                strokeWidth="12"
                strokeDasharray={`${dLen} ${c - dLen}`}
                transform="rotate(-90 58 58)"
              />
              <circle
                cx="58"
                cy="58"
                r={r}
                fill="none"
                stroke="#d6b874"
                strokeWidth="12"
                strokeDasharray={`${pLen} ${c - pLen}`}
                strokeDashoffset={-dLen}
                transform="rotate(-90 58 58)"
              />
              <circle
                cx="58"
                cy="58"
                r={r}
                fill="none"
                stroke="#5c5c68"
                strokeWidth="12"
                strokeDasharray={`${mLen} ${c - mLen}`}
                strokeDashoffset={-(dLen + pLen)}
                transform="rotate(-90 58 58)"
              />
            </>
          )}
          <text
            x="58"
            y="62"
            textAnchor="middle"
            fill="var(--ink)"
            fontSize="16"
            fontWeight="600"
          >
            {total}
          </text>
        </svg>
        <ul className="ra-legend">
          <li>
            <span className="ra-dot ra-dot-demo" />
            Demonstrated: <strong>{demonstrated}</strong>
          </li>
          <li>
            <span className="ra-dot ra-dot-part" />
            Partially demonstrated: <strong>{partial}</strong>
          </li>
          <li>
            <span className="ra-dot ra-dot-miss" />
            Not demonstrated: <strong>{missing}</strong>
          </li>
        </ul>
      </div>
      <p className="muted ra-chart-note">
        Distribution of evaluated job requirements by resume evidence level.
      </p>
    </div>
  );
}

function SkillComparisonChart({
  skills,
}: {
  skills: ResumeAnalysisResult["skillVerification"];
}) {
  const jobSkills = skills.filter((s) => s.requiredByJob).slice(0, 8);
  return (
    <div className="ra-chart-card">
      <h3>Job skills vs. Kynetic assessment evidence</h3>
      {jobSkills.length ? (
        <div className="ra-bar-list">
          {jobSkills.map((item) => (
            <div className="ra-bar-row" key={item.skill}>
              <div className="ra-bar-label">
                <span>{item.skill}</span>
                <span className="muted">
                  {item.assessmentScore !== null
                    ? `${item.assessmentScore}%`
                    : "Not assessed"}
                </span>
              </div>
              <div className="ra-bar-track" aria-hidden="true">
                {item.assessmentScore !== null && (
                  <div
                    className="ra-bar-fill"
                    style={{ width: `${Math.min(100, item.assessmentScore)}%` }}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">No job-specific technical skills extracted yet.</p>
      )}
      <p className="muted ra-chart-note">
        Only valid numerical Kynetic assessment scores are plotted; unassessed
        skills remain unmarked.
      </p>
    </div>
  );
}

function ComparisonProgressChart({
  older,
  newer,
}: {
  older: { label: string; score: number; result: ResumeAnalysisResult };
  newer: { label: string; score: number; result: ResumeAnalysisResult };
}) {
  const rows = [
    { label: older.label, score: older.score, b: older.result.scoreBreakdown },
    { label: newer.label, score: newer.score, b: newer.result.scoreBreakdown },
  ];
  return (
    <div className="ra-chart-card">
      <h3>Analysis progress comparison</h3>
      <div className="ra-bar-list">
        {rows.map((row) => (
          <div className="ra-bar-row" key={row.label}>
            <div className="ra-bar-label">
              <span>{row.label}</span>
              <strong>{row.score}%</strong>
            </div>
            <div className="ra-bar-track" aria-hidden="true">
              <div
                className="ra-bar-fill"
                style={{ width: `${Math.min(100, row.score)}%` }}
              />
            </div>
            <small className="muted">
              {row.b.demonstratedCount} demonstrated · {row.b.partialCount}{" "}
              partial · {row.b.missingCount} missing
            </small>
          </div>
        ))}
      </div>
      <p className="muted ra-chart-note">
        Compares saved match scores and requirement evidence counts across the
        two selected reports.
      </p>
    </div>
  );
}

export function ResumeAnalyzerPage({ analysisId }: { analysisId?: string }) {
  const { s, act, busy, reload } = useWorkspace();
  const router = useRouter();
  const [tab, setTab] = useState(analysisId ? "Report" : "Analyze");

  const resumes = s.documents.filter((d) =>
    /\.(pdf|docx)$/i.test(d.filename),
  );
  const [selectedSourceId, setSelectedSourceId] = useState(
    () => resumes[0]?.source_id || "",
  );
  const [jobMode, setJobMode] = useState<"existing" | "paste" | "pdf">(
    s.jobs.length ? "existing" : "paste",
  );
  const [selectedJobId, setSelectedJobId] = useState(() => s.jobs[0]?.id || "");
  const [provider, setProvider] = useState<ConversationProvider>(() =>
    defaultProvider(s.preferences, s.agents),
  );

  const [uploadResumeOpen, setUploadResumeOpen] = useState(false);
  const [reviseJobOpen, setReviseJobOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [newJobTitle, setNewJobTitle] = useState("");
  const [newJobDesc, setNewJobDesc] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfError, setPdfError] = useState("");
  const [pdfUploading, setPdfUploading] = useState(false);

  const [compareOlderId, setCompareOlderId] = useState("");
  const [compareNewerId, setCompareNewerId] = useState("");
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedSourceId && resumes.length) {
      setSelectedSourceId(resumes[0].source_id);
    }
  }, [resumes, selectedSourceId]);

  useEffect(() => {
    if (!selectedJobId && s.jobs.length) {
      setSelectedJobId(s.jobs[0].id);
    }
  }, [s.jobs, selectedJobId]);

  useEffect(() => {
    if (analysisId) setTab("Report");
  }, [analysisId]);

  const activeAnalysis = s.resumeAnalyses.find((a) => a.id === analysisId);
  const completedAnalyses = s.resumeAnalyses.filter(
    (a) => a.status === "completed" && a.parsedResult,
  );

  const selectedResume = resumes.find((r) => r.source_id === selectedSourceId);
  const selectedJob = s.jobs.find((j) => j.id === selectedJobId);

  const choosePdf = (candidate?: File) => {
    setPdfError("");
    if (!candidate) return;
    if (candidate.size === 0 || candidate.size > 5_000_000) {
      setPdfError("Choose a nonempty PDF up to 5 MB.");
      return;
    }
    if (
      !candidate.name.toLowerCase().endsWith(".pdf") ||
      (candidate.type &&
        candidate.type !== "application/pdf" &&
        candidate.type !== "application/octet-stream")
    ) {
      setPdfError("Choose a valid PDF file.");
      return;
    }
    setPdfFile(candidate);
  };

  const handleSaveNewJob = async (): Promise<string | null> => {
    if (jobMode === "existing") return selectedJobId || null;
    if (jobMode === "paste") {
      if (!newJobTitle.trim() || !newJobDesc.trim()) return null;
      const res = await act({
        op: "job.add",
        title: newJobTitle.trim(),
        description: newJobDesc.trim(),
      });
      if (res?.id) {
        setSelectedJobId(res.id);
        setJobMode("existing");
        return res.id;
      }
      return null;
    }
    if (!pdfFile) {
      setPdfError("Select a PDF job description first.");
      return null;
    }
    setPdfUploading(true);
    setPdfError("");
    try {
      const response = await fetch("/api/jobs/upload-pdf", {
        method: "POST",
        headers: {
          "content-type": pdfFile.type || "application/pdf",
          "x-document-name": encodeURIComponent(pdfFile.name),
          "x-job-title": encodeURIComponent(
            newJobTitle.trim() || pdfFile.name.replace(/\.pdf$/i, ""),
          ),
        },
        body: pdfFile,
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Could not upload job description PDF.");
      await reload();
      setSelectedJobId(data.id);
      setJobMode("existing");
      setPdfFile(null);
      return data.id;
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : "PDF upload failed.");
      return null;
    } finally {
      setPdfUploading(false);
    }
  };

  const startAnalysis = async () => {
    if (!selectedSourceId || !selectedJobId) return;
    setConfirmOpen(false);
    const res = await act(
      {
        op: "resume.analyze",
        sourceId: selectedSourceId,
        jobId: selectedJobId,
        provider,
        confirmed: true,
      },
      (r) => `/resume-analyzer/${r.id}`,
    );
    if (res?.id) setTab("Report");
  };

  const olderReport = completedAnalyses.find((a) => a.id === compareOlderId);
  const newerReport = completedAnalyses.find((a) => a.id === compareNewerId);

  return (
    <>
      <PageHeader
        title="Resume Analyzer"
        description="Compare your resume against job requirements, verify against Kynetic evidence, and plan improvements."
      >
        {activeAnalysis?.status === "completed" && (
          <button
            type="button"
            className="secondary no-print"
            onClick={() => window.print()}
          >
            <Icon name="file" size={16} />
            Export PDF
          </button>
        )}
      </PageHeader>

      <div className="no-print">
        <Tabs
          items={[
            ...(activeAnalysis ? ["Report"] : []),
            "Analyze",
            `History (${s.resumeAnalyses.length})`,
            "Compare",
          ]}
          active={
            tab.startsWith("History")
              ? `History (${s.resumeAnalyses.length})`
              : tab
          }
          onChange={(next) => {
            if (next.startsWith("History")) setTab("History");
            else setTab(next);
          }}
        />
      </div>

      {tab === "Analyze" && (
        <div className="ra-setup-grid">
          <section className="panel ra-glass">
            <h2>1. Select resume</h2>
            {resumes.length ? (
              <label>
                Existing PDF / DOCX resume
                <Select
                  aria-label="Resume document"
                  value={selectedSourceId}
                  onChange={(e) => setSelectedSourceId(e.target.value)}
                >
                  {resumes.map((doc) => (
                    <option key={doc.source_id} value={doc.source_id}>
                      {doc.filename} ({(doc.bytes / 1000).toFixed(1)} KB)
                    </option>
                  ))}
                </Select>
              </label>
            ) : (
              <p className="muted">
                No PDF or DOCX resumes found in Documents yet.
              </p>
            )}
            <div className="ra-inline-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setUploadResumeOpen(true)}
              >
                <Icon name="plus" size={15} />
                Upload new resume
              </button>
              <Link className="button ghost" href="/resources">
                Manage in Documents
              </Link>
            </div>
          </section>

          <section className="panel ra-glass">
            <h2>2. Select job description</h2>
            <div className="ra-mode-row" role="group" aria-label="Job source">
              <button
                type="button"
                className={jobMode === "existing" ? "" : "secondary"}
                onClick={() => setJobMode("existing")}
              >
                Saved job
              </button>
              <button
                type="button"
                className={jobMode === "paste" ? "" : "secondary"}
                onClick={() => setJobMode("paste")}
              >
                Paste new
              </button>
              <button
                type="button"
                className={jobMode === "pdf" ? "" : "secondary"}
                onClick={() => setJobMode("pdf")}
              >
                Upload PDF
              </button>
            </div>

            {jobMode === "existing" && (
              <>
                {s.jobs.length ? (
                  <label>
                    Saved job description
                    <Select
                      aria-label="Saved job"
                      value={selectedJobId}
                      onChange={(e) => setSelectedJobId(e.target.value)}
                    >
                      {s.jobs.map((job) => (
                        <option key={job.id} value={job.id}>
                          {job.title} (v{job.revision})
                        </option>
                      ))}
                    </Select>
                  </label>
                ) : (
                  <p className="muted">
                    No saved jobs yet. Paste one or upload a PDF.
                  </p>
                )}
                {selectedJob && (
                  <div className="ra-inline-actions">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setReviseJobOpen(true)}
                    >
                      <Icon name="edit" size={15} />
                      Edit / new version (v{selectedJob.revision + 1})
                    </button>
                    <Link className="button ghost" href={`/jobs/${selectedJob.id}`}>
                      Open in Jobs
                    </Link>
                  </div>
                )}
              </>
            )}

            {jobMode === "paste" && (
              <>
                <label>
                  Job title
                  <input
                    value={newJobTitle}
                    onChange={(e) => setNewJobTitle(e.target.value)}
                    maxLength={150}
                    placeholder="e.g. Backend Software Engineer"
                  />
                </label>
                <label>
                  Job description
                  <textarea
                    rows={5}
                    value={newJobDesc}
                    onChange={(e) => setNewJobDesc(e.target.value)}
                    maxLength={20000}
                    placeholder="Paste job requirements..."
                  />
                </label>
              </>
            )}

            {jobMode === "pdf" && (
              <>
                <label>
                  Job title (optional)
                  <input
                    value={newJobTitle}
                    onChange={(e) => setNewJobTitle(e.target.value)}
                    maxLength={150}
                    placeholder="Defaults to PDF filename"
                  />
                </label>
                <label>
                  Job description PDF (max 5 MB)
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={(e) => choosePdf(e.target.files?.[0])}
                  />
                </label>
                {pdfFile && (
                  <p className="muted">
                    Selected: <strong>{pdfFile.name}</strong> (
                    {(pdfFile.size / 1000).toFixed(1)} KB){" "}
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setPdfFile(null)}
                    >
                      Replace
                    </button>
                  </p>
                )}
                {pdfError && (
                  <p className="error-text" role="alert">
                    {pdfError}
                  </p>
                )}
              </>
            )}
          </section>

          <section className="panel ra-glass">
            <h2>3. Choose AI provider & confirm</h2>
            <ProviderSelect
              agents={s.agents}
              value={provider}
              onChange={setProvider}
              disabled={busy || pdfUploading}
            />
            <div className="ra-inline-actions">
              <button
                type="button"
                disabled={
                  busy ||
                  pdfUploading ||
                  !selectedSourceId ||
                  (jobMode === "existing" && !selectedJobId) ||
                  (jobMode === "paste" &&
                    (!newJobTitle.trim() || !newJobDesc.trim())) ||
                  (jobMode === "pdf" && !pdfFile)
                }
                onClick={async () => {
                  const jobId = await handleSaveNewJob();
                  if (jobId) setConfirmOpen(true);
                }}
              >
                Review & Analyze
                <Icon name="arrow" size={15} />
              </button>
            </div>
          </section>
        </div>
      )}

      {tab === "Report" && activeAnalysis && (
        <div className="ra-report">
          {[
            "preparing",
            "extracting",
            "analyzing",
            "verifying",
            "roadmap",
            "saving",
          ].includes(activeAnalysis.status) && (
            <section className="panel ra-glass">
              <h2>Analysis in progress</h2>
              <p role="status">{stageLabels[activeAnalysis.status]}</p>
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  void act({
                    op: "resume.cancel",
                    analysisId: activeAnalysis.id,
                  })
                }
              >
                Cancel analysis
              </button>
            </section>
          )}

          {["failed", "cancelled"].includes(activeAnalysis.status) && (
            <div className="generation-error" role="alert">
              <span className="generation-error-icon" aria-hidden="true">
                <Icon name="alert" size={18} />
              </span>
              <div className="generation-error-body">
                <p className="generation-error-title">
                  {activeAnalysis.status === "cancelled"
                    ? "Resume analysis cancelled"
                    : "Resume analysis failed"}
                </p>
                <p className="generation-error-detail">
                  {activeAnalysis.error ||
                    "Check your coding agent and try again."}
                </p>
                <div className="generation-error-actions">
                  <button
                    type="button"
                    onClick={() => {
                      setTab("Analyze");
                      router.push("/resume-analyzer");
                    }}
                  >
                    New analysis
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeAnalysis.status === "completed" &&
            activeAnalysis.parsedResult && (
              <>
                <section className="panel ra-glass ra-score-hero">
                  <div>
                    <p className="muted">
                      {activeAnalysis.job_title} (v{activeAnalysis.job_revision}
                      ) · Provider:{" "}
                      {agentProviders[activeAnalysis.provider]} ·{" "}
                      {stamp(activeAnalysis.created)}
                    </p>
                    <h2 className="ra-score-value">
                      {activeAnalysis.parsedResult.scoreBreakdown.score}% Match
                    </h2>
                    <p>{activeAnalysis.parsedResult.summary}</p>
                    <p className="muted">
                      {
                        activeAnalysis.parsedResult.scoreBreakdown
                          .explanation
                      }
                    </p>
                  </div>
                  <div className="ra-stat-pills">
                    <span className="badge">
                      {
                        activeAnalysis.parsedResult.scoreBreakdown
                          .demonstratedCount
                      }{" "}
                      Demonstrated
                    </span>
                    <span className="badge">
                      {activeAnalysis.parsedResult.scoreBreakdown.partialCount}{" "}
                      Partial
                    </span>
                    <span className="badge">
                      {activeAnalysis.parsedResult.scoreBreakdown.missingCount}{" "}
                      Not demonstrated
                    </span>
                  </div>
                </section>

                <div className="ra-charts-grid">
                  <RequirementDonutChart
                    demonstrated={
                      activeAnalysis.parsedResult.scoreBreakdown
                        .demonstratedCount
                    }
                    partial={
                      activeAnalysis.parsedResult.scoreBreakdown.partialCount
                    }
                    missing={
                      activeAnalysis.parsedResult.scoreBreakdown.missingCount
                    }
                  />
                  <SkillComparisonChart
                    skills={activeAnalysis.parsedResult.skillVerification}
                  />
                </div>

                <section className="panel ra-glass">
                  <h2>Requirement breakdown</h2>
                  <div className="ra-list">
                    {activeAnalysis.parsedResult.requirements.map((req, idx) => (
                      <article className="ra-item" key={`${req.name}-${idx}`}>
                        <div className="ra-item-head">
                          <strong>{req.name}</strong>
                          <div className="ra-item-badges">
                            <span className="badge">{req.importance}</span>
                            <span className="badge">
                              {statusLabels[req.status]}
                            </span>
                          </div>
                        </div>
                        <p>{req.explanation}</p>
                        {req.evidence.length > 0 && (
                          <ul className="ra-evidence-list">
                            {req.evidence.map((ev, i) => (
                              <li key={i}>{ev}</li>
                            ))}
                          </ul>
                        )}
                      </article>
                    ))}
                  </div>
                </section>

                <section className="panel ra-glass">
                  <h2>Kynetic skill verification</h2>
                  <div className="ra-list">
                    {activeAnalysis.parsedResult.skillVerification.map(
                      (skill) => (
                        <article className="ra-item" key={skill.skill}>
                          <div className="ra-item-head">
                            <strong>{skill.skill}</strong>
                            <span className="badge">{skill.status}</span>
                          </div>
                          <p className="muted">
                            {skill.inResume
                              ? "In resume"
                              : "Not in resume"}{" "}
                            · {skill.evidenceSummary}
                          </p>
                          <p>{skill.explanation}</p>
                        </article>
                      ),
                    )}
                  </div>
                </section>

                <div className="two-columns">
                  <section className="panel ra-glass">
                    <h2>Strengths</h2>
                    {activeAnalysis.parsedResult.strengths.length ? (
                      <div className="ra-list">
                        {activeAnalysis.parsedResult.strengths.map((st, i) => (
                          <article className="ra-item" key={i}>
                            <strong>{st.title}</strong>
                            <p>{st.detail}</p>
                            {st.evidence && (
                              <p className="muted">Evidence: {st.evidence}</p>
                            )}
                          </article>
                        ))}
                      </div>
                    ) : (
                      <p className="muted">No specific strengths highlighted.</p>
                    )}
                  </section>

                  <section className="panel ra-glass">
                    <h2>Missing evidence</h2>
                    {activeAnalysis.parsedResult.missingEvidence.length ? (
                      <div className="ra-list">
                        {activeAnalysis.parsedResult.missingEvidence.map(
                          (me, i) => (
                            <article className="ra-item" key={i}>
                              <div className="ra-item-head">
                                <strong>{me.requirement}</strong>
                                <span className="badge">{me.importance}</span>
                              </div>
                              <p>{me.detail}</p>
                            </article>
                          ),
                        )}
                      </div>
                    ) : (
                      <p className="muted">No missing requirements noted.</p>
                    )}
                  </section>
                </div>

                <div className="two-columns">
                  <section className="panel ra-glass">
                    <h2>Experience & project relevance</h2>
                    {activeAnalysis.parsedResult.experienceRelevance.length ? (
                      <div className="ra-list">
                        {activeAnalysis.parsedResult.experienceRelevance.map(
                          (ex, i) => (
                            <article className="ra-item" key={i}>
                              <strong>{ex.item}</strong>
                              <p>{ex.relevance}</p>
                              <p className="muted">{ex.whyItMatters}</p>
                            </article>
                          ),
                        )}
                      </div>
                    ) : (
                      <p className="muted">No project relevance items noted.</p>
                    )}
                  </section>

                  <section className="panel ra-glass">
                    <h2>Resume improvement suggestions</h2>
                    {activeAnalysis.parsedResult.resumeSuggestions.length ? (
                      <div className="ra-list">
                        {activeAnalysis.parsedResult.resumeSuggestions.map(
                          (sg, i) => (
                            <article className="ra-item" key={i}>
                              <strong>{sg.target}</strong>
                              <p>{sg.suggestion}</p>
                              <p className="muted">{sg.rationale}</p>
                            </article>
                          ),
                        )}
                      </div>
                    ) : (
                      <p className="muted">No suggestions generated.</p>
                    )}
                  </section>
                </div>

                <section className="panel ra-glass">
                  <div className="ra-item-head">
                    <h2>Improvement roadmap</h2>
                    <Progress
                      done={
                        activeAnalysis.parsedResult.roadmapTasks.filter(
                          (t) => activeAnalysis.progress[t.id] === "completed",
                        ).length
                      }
                      total={activeAnalysis.parsedResult.roadmapTasks.length}
                      label="Roadmap completion"
                    />
                  </div>
                  <div className="ra-list">
                    {activeAnalysis.parsedResult.roadmapTasks.map((task) => {
                      const currentStatus =
                        activeAnalysis.progress[task.id] || "not_started";
                      const link = featureRoutes[task.kyneticFeature];
                      return (
                        <article className="ra-item" key={task.id}>
                          <div className="ra-item-head">
                            <strong>{task.title}</strong>
                            <div className="ra-item-badges">
                              <span className="badge">{task.priority}</span>
                              <Select
                                aria-label={`Status for ${task.title}`}
                                value={currentStatus}
                                disabled={busy}
                                onChange={(e) =>
                                  void act({
                                    op: "resume.roadmap",
                                    analysisId: activeAnalysis.id,
                                    taskId: task.id,
                                    status: e.target.value as RoadmapTaskStatus,
                                  })
                                }
                              >
                                {(
                                  Object.entries(roadmapStatusLabels) as [
                                    RoadmapTaskStatus,
                                    string,
                                  ][]
                                ).map(([k, v]) => (
                                  <option key={k} value={k}>
                                    {v}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          </div>
                          <p>{task.explanation}</p>
                          <p className="muted">
                            Priority reason: {task.priorityReason} · Next:{" "}
                            {task.action}
                          </p>
                          {link && (
                            <Link className="button secondary no-print" href={link.href}>
                              {link.label}
                            </Link>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
        </div>
      )}

      {tab.startsWith("History") && (
        <section className="panel ra-glass">
          <h2>Saved analysis reports</h2>
          {s.resumeAnalyses.length ? (
            <div className="ra-list">
              {s.resumeAnalyses.map((item) => {
                const doc = s.documents.find(
                  (d) => d.source_id === item.source_id,
                );
                return (
                  <div className="ra-item" key={item.id}>
                    <div className="ra-item-head">
                      <div>
                        <strong>
                          {item.job_title} (v{item.job_revision})
                        </strong>
                        <p className="muted">
                          Resume: {doc?.filename || "Saved resume"} ·{" "}
                          {agentProviders[item.provider]} · {item.status} ·{" "}
                          {item.match_score !== null
                            ? `${item.match_score}%`
                            : "—"}
                        </p>
                      </div>
                      <div className="ra-inline-actions">
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            setTab("Report");
                            router.push(`/resume-analyzer/${item.id}`);
                          }}
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => setDeleteTargetId(item.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty icon="file" title="No resume analyses yet">
              <p>Run your first analysis from the Analyze tab.</p>
            </Empty>
          )}
        </section>
      )}

      {tab === "Compare" && (
        <section className="panel ra-glass">
          <h2>Compare analysis reports</h2>
          {completedAnalyses.length >= 2 ? (
            <>
              <div className="two-columns">
                <label>
                  Older analysis
                  <Select
                    aria-label="Older analysis"
                    value={compareOlderId}
                    onChange={(e) => setCompareOlderId(e.target.value)}
                  >
                    <option value="">Select older report</option>
                    {completedAnalyses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.job_title} (v{a.job_revision}) · {a.match_score}% ·{" "}
                        {stamp(a.created)}
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  Newer analysis
                  <Select
                    aria-label="Newer analysis"
                    value={compareNewerId}
                    onChange={(e) => setCompareNewerId(e.target.value)}
                  >
                    <option value="">Select newer report</option>
                    {completedAnalyses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.job_title} (v{a.job_revision}) · {a.match_score}% ·{" "}
                        {stamp(a.created)}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              {olderReport?.parsedResult && newerReport?.parsedResult && (
                <>
                  {(olderReport.job_id !== newerReport.job_id ||
                    olderReport.job_revision !== newerReport.job_revision) && (
                    <div className="notice" role="status">
                      These reports use different job descriptions or versions (v
                      {olderReport.job_revision} vs v{newerReport.job_revision}
                      ). Score differences are not a direct measure of resume
                      improvement.
                    </div>
                  )}
                  <ComparisonProgressChart
                    older={{
                      label: `Older (${stamp(olderReport.created)})`,
                      score: olderReport.match_score ?? 0,
                      result: olderReport.parsedResult,
                    }}
                    newer={{
                      label: `Newer (${stamp(newerReport.created)})`,
                      score: newerReport.match_score ?? 0,
                      result: newerReport.parsedResult,
                    }}
                  />
                </>
              )}
            </>
          ) : (
            <p className="muted">
              Complete at least two resume analyses to compare progress.
            </p>
          )}
        </section>
      )}

      {uploadResumeOpen && (
        <Modal
          title="Upload resume (PDF or DOCX)"
          onClose={() => setUploadResumeOpen(false)}
        >
          <DocumentUpload
            onUploaded={(result) => {
              if (result.id) setSelectedSourceId(result.id);
              setUploadResumeOpen(false);
            }}
            onCancel={() => setUploadResumeOpen(false)}
          />
        </Modal>
      )}

      {reviseJobOpen && selectedJob && (
        <Modal
          title={`New version of ${selectedJob.title} (v${selectedJob.revision + 1})`}
          onClose={() => setReviseJobOpen(false)}
        >
          <ActionForm
            label="Save new version"
            onCancel={() => setReviseJobOpen(false)}
            submit={async (form) => {
              await act({
                op: "job.revise",
                jobId: selectedJob.id,
                revision: selectedJob.revision,
                title: value(form, "title"),
                description: value(form, "description"),
              });
              setReviseJobOpen(false);
            }}
          >
            <p className="muted">
              Previous versions remain preserved for existing historical reports.
            </p>
            <label>
              Job title
              <input
                name="title"
                required
                maxLength={150}
                defaultValue={selectedJob.title}
              />
            </label>
            <label>
              Job description
              <textarea
                name="description"
                rows={7}
                required
                maxLength={20000}
                defaultValue={selectedJob.description}
              />
            </label>
          </ActionForm>
        </Modal>
      )}

      {confirmOpen && selectedResume && selectedJob && (
        <Modal
          title="Confirm resume analysis"
          onClose={() => setConfirmOpen(false)}
        >
          <p>
            <strong>Resume:</strong> {selectedResume.filename}
          </p>
          <p>
            <strong>Job:</strong> {selectedJob.title} (v{selectedJob.revision})
          </p>
          <p>
            <strong>AI provider:</strong> {agentProviders[provider]}
          </p>
          <p className="muted">
            Extracted text from your selected resume and job description will be
            sent to {agentProviders[provider]} for analysis. Original binary
            files are not transmitted or modified.
          </p>
          <div className="ra-inline-actions">
            <button type="button" disabled={busy} onClick={() => void startAnalysis()}>
              Confirm & Start Analysis
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}

      {deleteTargetId && (
        <Modal
          title="Delete analysis report?"
          onClose={() => setDeleteTargetId(null)}
        >
          <p>
            Only this saved analysis report will be deleted. Your original
            resume and saved job description will remain untouched.
          </p>
          <div className="ra-inline-actions">
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={async () => {
                const target = deleteTargetId;
                setDeleteTargetId(null);
                await act({ op: "resume.delete", analysisId: target });
                if (analysisId === target) {
                  setTab("History");
                  router.push("/resume-analyzer");
                }
              }}
            >
              Delete report
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setDeleteTargetId(null)}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
