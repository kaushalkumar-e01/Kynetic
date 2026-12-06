"use client";
import { Select } from "./select";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Icon,
  PageHeader,
  Modal,
  ActionForm,
  Field,
  Tabs,
  Empty,
  useWorkspace,
  parse,
  value,
  moduleUrl,
  stamp,
  request,
} from "./ui";
import { JobSearch } from "./job-search";
import { ProviderSelect, agentProviders, defaultProvider } from "./provider-select";
import type { ConversationProvider } from "../agents/configured";
import type { Requirement, TopicId } from "../modules/types";
export function JobsPage({ jobId }: { jobId?: string }) {
  const { s, act, busy, reload } = useWorkspace();
  const params = useSearchParams();
  const [search, setSearch] = useState(!jobId);
  const keywords = useRef<HTMLInputElement>(null);
  const focusSearch = useRef(false);
  const [add, setAdd] = useState(() => params.get("add") === "1"),
    [tab, setTab] = useState("Requirements"),
    [review, setReview] = useState(false),
    [revise, setRevise] = useState(false),
    [addMode, setAddMode] = useState<"paste" | "pdf">("paste"),
    [pdfFile, setPdfFile] = useState<File | null>(null),
    [pdfTitle, setPdfTitle] = useState(""),
    [pdfError, setPdfError] = useState(""),
    [pdfBusy, setPdfBusy] = useState(false);

  const resumes = s.documents.filter((d) => /\.(pdf|docx)$/i.test(d.filename));
  const paramResume = params.get("resume") || "";
  const [selectedResumeId, setSelectedResumeId] = useState(
    () => paramResume || resumes[0]?.source_id || "",
  );
  const appliedParam = useRef("");
  const [provider, setProvider] = useState<ConversationProvider>(() =>
    defaultProvider(s.preferences, s.agents),
  );
  const [confirmCompare, setConfirmCompare] = useState(false);
  const [adoptedGoalNotice, setAdoptedGoalNotice] = useState("");

  useEffect(() => {
    if (
      paramResume &&
      appliedParam.current !== paramResume &&
      resumes.some((r) => r.source_id === paramResume)
    ) {
      appliedParam.current = paramResume;
      setSelectedResumeId(paramResume);
    } else if (
      (!selectedResumeId ||
        !resumes.some((r) => r.source_id === selectedResumeId)) &&
      resumes.length
    ) {
      setSelectedResumeId(resumes[0].source_id);
    }
  }, [paramResume, resumes, selectedResumeId]);

  const job =
      s.jobs.find((j) => j.id === jobId) || (!jobId ? s.jobs[0] : undefined),
    requirements = job ? parse<Requirement[]>(job.requirements) : [];
  const latestComparison = job
    ? s.resumeAnalyses.find((a) => a.job_id === job.id)
    : undefined;
  const selectedResume = resumes.find((r) => r.source_id === selectedResumeId);
  return (
    <>
      <PageHeader
        title="Jobs"
        description="Turn a role’s requirements into focused preparation."
      >
        <button
          aria-controls={search ? "job-search" : undefined}
          onClick={() => {
            if (keywords.current) keywords.current.focus();
            else {
              focusSearch.current = true;
              setSearch(true);
            }
          }}
        >
          <Icon name="search" />
          Search Jobs
        </button>
        <button className="secondary" onClick={() => setAdd(true)}>
          <Icon name="plus" />
          Add Job
        </button>
      </PageHeader>
      {search && (
        <JobSearch
          keywordRef={(input) => {
            keywords.current = input;
            if (input && focusSearch.current) {
              focusSearch.current = false;
              input.focus();
            }
          }}
        />
      )}
      {s.jobs.length > 0 && (
        <div className="role-switcher">
          {s.jobs.map((j) => (
            <Link
              key={j.id}
              className={j.id === job?.id ? "selected" : ""}
              href={`/jobs/${j.id}`}
            >
              {j.title}
            </Link>
          ))}
        </div>
      )}
      {job ? (
        <>
          <div className="section-title">
            <div>
              <h2>{job.title}</h2>
              <p className="muted">
                {job.reviewed
                  ? `Requirements reviewed · Version ${job.revision}`
                  : "Requirements need your review"}
              </p>
            </div>
            <button className="text-button" onClick={() => setReview(true)}>
              <Icon name="edit" size={17} />
              Review requirements
            </button>
          </div>
          <Tabs
            items={["Requirements", "Preparation plan", "Job description"]}
            active={tab}
            onChange={setTab}
          />
          {!job.reviewed && (
            <div className="notice">
              Each JD line is a proposal. Review inclusion, priority and topic
              mappings before adopting a preparation plan.
              <button className="secondary" onClick={() => setReview(true)}>
                Review extracted requirements
              </button>
            </div>
          )}
          {tab === "Requirements" ? (
            <>
              <h2 className="section-heading">What the role asks for</h2>
              <p className="section-description">
                Evidence linked from your learning history.
              </p>
              <div className="panel table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Requirement</th>
                      <th>Priority</th>
                      <th>Your evidence</th>
                      <th>Next step</th>
                    </tr>
                  </thead>
                  <tbody>
                    {job.coverage.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <strong>{r.text}</strong>
                        </td>
                        <td>
                          <span className="badge">
                            {r.priority === "required"
                              ? "Required"
                              : "Preferred"}
                          </span>
                        </td>
                        <td>
                          <span className="row">
                            <Icon
                              name={
                                r.state === "partial: limited quiz evidence"
                                  ? "check"
                                  : "circle"
                              }
                            />
                            {r.state}
                          </span>
                          {r.skillEvidence.map((e) => (
                            <p key={e.sessionId}>
                              <Link href={`/${e.surface}/${e.sessionId}`}>
                                {e.scope}: {e.score}/100
                              </Link>{" "}
                              · limited scope; review against the requirement
                            </p>
                          ))}
                          <small>
                            {r.evidence.length
                              ? `${r.evidence.length} task results`
                              : "No eligible attempt yet"}
                          </small>
                        </td>
                        <td>
                          {r.evidence[0] ? (
                            <Link
                              href={`/assessments/${s.history.find((h) => h.id === r.evidence[0].attemptId)?.session_id}`}
                            >
                              Review evidence
                              <Icon name="arrow" size={18} />
                            </Link>
                          ) : (
                            <Link href="/projects">
                              Choose a module
                              <Icon name="arrow" size={18} />
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="two-columns">
                <section className="panel">
                  <h2>From the job description</h2>
                  <p className="quote">
                    “
                    {requirements
                      .filter((r) => r.included)
                      .slice(0, 2)
                      .map((r) => r.text)
                      .join(" ")}
                    ”
                  </p>
                  <small>Original source text · {job.title}</small>
                </section>
                <section className="panel">
                  <h2>Focus your preparation</h2>
                  {job.preparation ? (
                    <ol className="preparation-list">
                      {parse<{ tasks: { action: string }[] }>(job.preparation)
                        .tasks.slice(0, 3)
                        .map((t, i) => (
                          <li key={i}>{t.action}</li>
                        ))}
                    </ol>
                  ) : (
                    <p>
                      Review the requirements and choose your preparation
                      timeline. Unmapped items need other evidence.
                    </p>
                  )}
                  <button onClick={() => setTab("Preparation plan")}>
                    Review preparation plan
                    <Icon name="arrow" />
                  </button>
                </section>
              </div>
              <section className="panel">
                <div className="section-title">
                  <div>
                    <h2>Compare with a resume</h2>
                    <p className="muted">
                      Check which job requirements are demonstrated in an
                      uploaded PDF or DOCX resume.
                    </p>
                  </div>
                </div>
                {resumes.length ? (
                  <div className="two-columns">
                    <label>
                      Resume document
                      <Select
                        aria-label="Resume document"
                        value={selectedResumeId}
                        onChange={(e) => setSelectedResumeId(e.target.value)}
                      >
                        {resumes.map((doc) => (
                          <option key={doc.source_id} value={doc.source_id}>
                            {doc.filename} ({(doc.bytes / 1000).toFixed(1)} KB)
                          </option>
                        ))}
                      </Select>
                    </label>
                    <ProviderSelect
                      agents={s.agents}
                      value={provider}
                      onChange={setProvider}
                      disabled={busy}
                    />
                  </div>
                ) : (
                  <p className="muted">
                    No PDF or DOCX resumes in Documents yet.{" "}
                    <Link href="/resources?add=document">Upload a resume</Link>
                  </p>
                )}
                <div className="ra-inline-actions">
                  <button
                    type="button"
                    disabled={busy || !selectedResumeId}
                    onClick={() => setConfirmCompare(true)}
                  >
                    Compare resume
                    <Icon name="arrow" size={15} />
                  </button>
                  <Link className="button secondary" href="/resources">
                    Manage resumes
                  </Link>
                </div>

                {latestComparison && (
                  <div className="ra-item" style={{ marginTop: "16px" }}>
                    {[
                      "preparing",
                      "extracting",
                      "analyzing",
                      "verifying",
                      "roadmap",
                      "saving",
                    ].includes(latestComparison.status) && (
                      <div className="notice" role="status">
                        Comparing resume ({latestComparison.status})…
                        <button
                          type="button"
                          className="secondary"
                          onClick={() =>
                            void act({
                              op: "resume.cancel",
                              analysisId: latestComparison.id,
                            })
                          }
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                    {["failed", "cancelled"].includes(
                      latestComparison.status,
                    ) && (
                      <div className="generation-error" role="alert">
                        <span
                          className="generation-error-icon"
                          aria-hidden="true"
                        >
                          <Icon name="alert" size={18} />
                        </span>
                        <div className="generation-error-body">
                          <p className="generation-error-title">
                            {latestComparison.status === "cancelled"
                              ? "Resume comparison cancelled"
                              : "Resume comparison failed"}
                          </p>
                          <p className="generation-error-detail">
                            {latestComparison.error ||
                              "Check your coding agent and try again."}
                          </p>
                        </div>
                      </div>
                    )}
                    {latestComparison.status === "completed" &&
                      latestComparison.parsedResult && (
                        <>
                          <div className="section-title">
                            <div>
                              <h3>
                                Match:{" "}
                                {
                                  latestComparison.parsedResult.scoreBreakdown
                                    .score
                                }
                                % (v{latestComparison.job_revision})
                              </h3>
                              <p className="muted">
                                {
                                  latestComparison.parsedResult.scoreBreakdown
                                    .demonstratedCount
                                }{" "}
                                demonstrated ·{" "}
                                {
                                  latestComparison.parsedResult.scoreBreakdown
                                    .partialCount
                                }{" "}
                                partial ·{" "}
                                {
                                  latestComparison.parsedResult.scoreBreakdown
                                    .missingCount
                                }{" "}
                                not demonstrated
                              </p>
                            </div>
                            <button
                              type="button"
                              className="secondary"
                              disabled={busy}
                              onClick={async () => {
                                const res = await act({
                                  op: "resume.adoptTasks",
                                  analysisId: latestComparison.id,
                                });
                                if (res) {
                                  setAdoptedGoalNotice(
                                    "Gap tasks added to Goals and Today.",
                                  );
                                }
                              }}
                            >
                              Add gap tasks to Goals
                            </button>
                          </div>
                          {adoptedGoalNotice && (
                            <p className="notice" role="status">
                              {adoptedGoalNotice}{" "}
                              <Link href="/roadmaps">Open Goals</Link> ·{" "}
                              <Link href="/today">Open Today</Link>
                            </p>
                          )}
                          <p>{latestComparison.parsedResult.summary}</p>
                          <p className="muted">
                            {
                              latestComparison.parsedResult.scoreBreakdown
                                .explanation
                            }
                          </p>
                          <div className="ra-list">
                            {latestComparison.parsedResult.requirements.map(
                              (reqItem, idx) => (
                                <div className="ra-item" key={idx}>
                                  <div className="ra-item-head">
                                    <strong>{reqItem.name}</strong>
                                    <span className="badge">
                                      {reqItem.status.replaceAll("_", " ")}
                                    </span>
                                  </div>
                                  <p>{reqItem.explanation}</p>
                                  {reqItem.evidence.length > 0 && (
                                    <p className="muted">
                                      Evidence: {reqItem.evidence.join(" · ")}
                                    </p>
                                  )}
                                </div>
                              ),
                            )}
                          </div>
                          {latestComparison.parsedResult.resumeSuggestions
                            .length > 0 && (
                            <div style={{ marginTop: "14px" }}>
                              <h4>Resume improvement suggestions</h4>
                              <ul className="ra-evidence-list">
                                {latestComparison.parsedResult.resumeSuggestions.map(
                                  (sg, i) => (
                                    <li key={i}>
                                      <strong>{sg.target}:</strong>{" "}
                                      {sg.suggestion}
                                    </li>
                                  ),
                                )}
                              </ul>
                            </div>
                          )}
                        </>
                      )}
                  </div>
                )}
              </section>
            </>
          ) : tab === "Job description" ? (
            <section className="panel">
              <div className="section-title">
                <h2>
                  {job.source_url
                    ? "Saved job description"
                    : "Original job description"}
                </h2>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setRevise(true)}
                >
                  <Icon name="edit" size={15} />
                  Edit / new version (v{job.revision + 1})
                </button>
              </div>
              {job.source_url && (
                <a
                  className="row"
                  href={job.source_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  View original posting <Icon name="external" size={14} />
                </a>
              )}
              {job.source_description_truncated === 1 && (
                <p className="muted">
                  Open the posting to read the full description.
                </p>
              )}
              <p className="pre-wrap">{job.description}</p>
              <details>
                <summary>Source spans</summary>
                {requirements.map((r) => (
                  <p key={r.id}>
                    <code>
                      {r.start}–{r.end}
                    </code>{" "}
                    · {r.text}
                  </p>
                ))}
              </details>
            </section>
          ) : (
            <div className="content-with-aside">
              <div>
                <h2 className="section-heading">Focused preparation</h2>
                <p>
                  Review relevant topics, practise a check, then explain the
                  tradeoffs in a real module. Quizzes cannot establish
                  employment duration or credentials.
                </p>
                <section className="panel">
                  <ActionForm
                    label="Adopt this preparation plan"
                    submit={(f) =>
                      act({
                        op: "job.prepare",
                        jobId: job.id,
                        revision: job.revision,
                        days: Number(value(f, "days")),
                      })
                    }
                  >
                    <div className="field">
                      <label htmlFor="days">Available days</label>
                      <input
                        id="days"
                        name="days"
                        type="number"
                        defaultValue={14}
                        min={1}
                        max={365}
                        required
                      />
                    </div>
                    <ol className="preparation-list">
                      {requirements
                        .filter((r) => r.included)
                        .map((r) => (
                          <li key={r.id}>
                            {r.topic
                              ? `Review ${s.topics.find((t) => t.id === r.topic)?.title}, take a module check, and practise explaining a decision.`
                              : `Clarify “${r.text}” with your actual experience or other evidence.`}
                          </li>
                        ))}
                    </ol>
                    <p className="muted">
                      Timeline is saved with the plan. Tasks are not
                      automatically scheduled.
                    </p>
                  </ActionForm>
                </section>
                <details>
                  <summary>
                    Saved plan and requirement versions (
                    {s.careerVersions.filter((v) => v.job_id === job.id).length}
                    )
                  </summary>
                  {s.careerVersions
                    .filter((v) => v.job_id === job.id)
                    .map((v) => (
                      <details key={v.id}>
                        <summary>
                          {v.kind} · Version {v.revision} · {stamp(v.created)}
                        </summary>
                        <pre>{JSON.stringify(parse(v.payload), null, 2)}</pre>
                      </details>
                    ))}
                </details>
              </div>
              <section className="panel">
                <h2>Practise explaining your work</h2>
                <p>
                  Use reviewed requirements and an actual project module. No
                  personal achievements are invented.
                </p>
                {job.preparation ? (
                  <ActionForm
                    label="Start text interview"
                    submit={(f) =>
                      act(
                        {
                          op: "interview.start",
                          jobId: job.id,
                          moduleId: value(f, "module") || null,
                          mode: value(f, "mode") as "practice" | "coached",
                        },
                        (r) => `/interviews/${r.id}`,
                      )
                    }
                  >
                    <div className="field">
                      <label htmlFor="module">Project example (optional)</label>
                      <Select id="module" name="module">
                        <option value="">No selected module</option>
                        {s.modules
                          .filter((m) => !m.archived)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                      </Select>
                    </div>
                    <div className="field">
                      <label htmlFor="mode">Practice mode</label>
                      <Select id="mode" name="mode">
                        <option value="practice">Without coaching</option>
                        <option value="coached">Coached practice</option>
                      </Select>
                    </div>
                  </ActionForm>
                ) : (
                  <p className="muted">Adopt a preparation plan to start.</p>
                )}
              </section>
            </div>
          )}
        </>
      ) : (
        <Empty title="No saved jobs" icon="briefcase">
          <p>Save a listing or add a job description to start preparing.</p>
        </Empty>
      )}
      {add && (
        <Modal title="Add Job" wide onClose={() => setAdd(false)}>
          <div className="ra-mode-row" role="group" aria-label="Job input mode">
            <button
              type="button"
              className={addMode === "paste" ? "" : "secondary"}
              onClick={() => setAddMode("paste")}
            >
              Paste description
            </button>
            <button
              type="button"
              className={addMode === "pdf" ? "" : "secondary"}
              onClick={() => setAddMode("pdf")}
            >
              Upload PDF (max 5 MB)
            </button>
          </div>
          {addMode === "paste" ? (
            <ActionForm
              label="Extract lines for review"
              onCancel={() => setAdd(false)}
              submit={async (f) => {
                if (
                  await act(
                    {
                      op: "job.add",
                      title: value(f, "title"),
                      description: value(f, "description"),
                    },
                    (r) => `/jobs/${r.id}`,
                  )
                )
                  setAdd(false);
              }}
            >
              <Field name="title" label="Role / company" max={150} />
              <Field
                name="description"
                label="Job description (up to 40 non-empty lines)"
                multiline
                max={20000}
              />
              <small>
                Original text is retained in full; the first 40 non-empty lines
                are extracted for requirement review.
              </small>
            </ActionForm>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!pdfFile || pdfBusy) return;
                setPdfBusy(true);
                setPdfError("");
                try {
                  const res = await fetch("/api/jobs/upload-pdf", {
                    method: "POST",
                    headers: {
                      "content-type": pdfFile.type || "application/pdf",
                      "x-document-name": encodeURIComponent(pdfFile.name),
                      "x-job-title": encodeURIComponent(
                        pdfTitle.trim() || pdfFile.name.replace(/\.pdf$/i, ""),
                      ),
                    },
                    body: pdfFile,
                  });
                  const data = await res.json();
                  if (!res.ok)
                    throw new Error(data.error || "Could not upload PDF.");
                  await reload();
                  setPdfFile(null);
                  setPdfTitle("");
                  setAdd(false);
                } catch (err) {
                  setPdfError(
                    err instanceof Error ? err.message : "Upload failed.",
                  );
                } finally {
                  setPdfBusy(false);
                }
              }}
            >
              <label>
                Role / company (optional)
                <input
                  value={pdfTitle}
                  onChange={(e) => setPdfTitle(e.target.value)}
                  maxLength={150}
                  placeholder="Defaults to PDF filename"
                />
              </label>
              <label>
                Job description PDF
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(e) => {
                    setPdfError("");
                    const candidate = e.target.files?.[0];
                    if (!candidate) return;
                    if (candidate.size === 0 || candidate.size > 5_000_000) {
                      setPdfError("Choose a nonempty PDF up to 5 MB.");
                      return;
                    }
                    if (!candidate.name.toLowerCase().endsWith(".pdf")) {
                      setPdfError("Choose a valid PDF file.");
                      return;
                    }
                    setPdfFile(candidate);
                  }}
                />
              </label>
              {pdfFile && (
                <p className="muted">
                  Selected: <strong>{pdfFile.name}</strong> (
                  {(pdfFile.size / 1000).toFixed(1)} KB)
                </p>
              )}
              {pdfError && (
                <p className="error-text" role="alert">
                  {pdfError}
                </p>
              )}
              <div className="ra-inline-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setAdd(false)}
                >
                  Cancel
                </button>
                <button disabled={!pdfFile || pdfBusy}>
                  {pdfBusy ? "Uploading…" : "Upload & extract"}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
      {revise && job && (
        <Modal
          title={`New version of ${job.title} (v${job.revision + 1})`}
          wide
          onClose={() => setRevise(false)}
        >
          <ActionForm
            label="Save new version"
            onCancel={() => setRevise(false)}
            submit={async (f) => {
              await act({
                op: "job.revise",
                jobId: job.id,
                revision: job.revision,
                title: value(f, "title"),
                description: value(f, "description"),
              });
              setRevise(false);
            }}
          >
            <p className="muted">
              Previous versions remain preserved for historical comparisons.
            </p>
            <Field
              name="title"
              label="Role / company"
              max={150}
              defaultValue={job.title}
            />
            <Field
              name="description"
              label="Job description"
              multiline
              max={20000}
              defaultValue={job.description}
            />
          </ActionForm>
        </Modal>
      )}
      {confirmCompare && job && selectedResume && (
        <Modal
          title="Confirm resume comparison"
          onClose={() => setConfirmCompare(false)}
        >
          <p>
            <strong>Resume:</strong> {selectedResume.filename}
          </p>
          <p>
            <strong>Job:</strong> {job.title} (v{job.revision})
          </p>
          <p>
            <strong>AI provider:</strong> {agentProviders[provider]}
          </p>
          <p className="muted">
            Extracted text from your selected resume and job description will be
            sent to {agentProviders[provider]} for comparison.
          </p>
          <div className="ra-inline-actions">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setConfirmCompare(false);
                setAdoptedGoalNotice("");
                await act({
                  op: "resume.analyze",
                  sourceId: selectedResume.source_id,
                  jobId: job.id,
                  provider,
                  confirmed: true,
                });
              }}
            >
              Confirm & Compare
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmCompare(false)}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
      {review && job && (
        <Modal
          title="Review requirements"
          wide
          onClose={() => setReview(false)}
        >
          <p>
            Keep actual requirements, exclude unrelated lines, and map only
            relevant topics.
          </p>
          {job.listing_id && job.description.split("\n").length > 40 && (
            <p className="muted">
              Review covers the first 40 lines. Open the Job description tab to
              read the rest.
            </p>
          )}
          <ActionForm
            label="Adopt reviewed requirement set"
            onCancel={() => setReview(false)}
            submit={async (f) => {
              if (
                await act({
                  op: "job.review",
                  jobId: job.id,
                  revision: job.revision,
                  requirements: requirements.map((r) => ({
                    id: r.id,
                    skill: value(f, `skill-${r.id}`) || null,
                    topic: (value(f, `topic-${r.id}`) ||
                      null) as TopicId | null,
                    priority: value(f, `priority-${r.id}`) as
                      | "required"
                      | "preferred",
                    included: f.has(`include-${r.id}`),
                  })),
                })
              )
                setReview(false);
            }}
          >
            {requirements.map((r) => (
              <fieldset className="requirement-field" key={r.id}>
                <legend>{r.text}</legend>
                <small>
                  Exact source characters {r.start}–{r.end}
                </small>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    name={`include-${r.id}`}
                    defaultChecked={r.included}
                  />
                  Include requirement
                </label>
                <label>
                  Skill mapping (optional, any skill)
                  <input
                    name={`skill-${r.id}`}
                    defaultValue={r.skill || ""}
                    maxLength={80}
                    placeholder="python"
                  />
                </label>
                <div className="two-columns">
                  <div className="field">
                    <label htmlFor={`topic-${r.id}`}>Topic mapping</label>
                    <Select
                      id={`topic-${r.id}`}
                      name={`topic-${r.id}`}
                      defaultValue={r.topic || ""}
                    >
                      <option value="">Unmapped / needs other evidence</option>
                      {s.topics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="field">
                    <label htmlFor={`priority-${r.id}`}>Priority</label>
                    <Select
                      id={`priority-${r.id}`}
                      name={`priority-${r.id}`}
                      defaultValue={r.priority}
                    >
                      <option value="required">Required</option>
                      <option value="preferred">Preferred</option>
                    </Select>
                  </div>
                </div>
              </fieldset>
            ))}
          </ActionForm>
        </Modal>
      )}
    </>
  );
}
export function InterviewsPage() {
  const { s } = useWorkspace();
  return (
    <>
      <PageHeader
        title="Interview practice"
        description="Explain the decisions behind your project."
      >
        <Link className="button" href="/jobs">
          Choose a role
          <Icon name="arrow" />
        </Link>
      </PageHeader>
      {s.interviews.length ? (
        <section className="panel activity-list">
          {s.interviews.map((i) => (
            <Link className="activity" key={i.id} href={`/interviews/${i.id}`}>
              <Icon name="interview" size={27} />
              <div>
                <strong>{s.jobs.find((j) => j.id === i.job_id)?.title}</strong>
                <p>
                  {i.mode} · {stamp(i.created)} ·{" "}
                  {i.answers ? "Review practice" : "Continue answering"}
                </p>
              </div>
              <Icon name="arrow" />
            </Link>
          ))}
        </section>
      ) : (
        <Empty title="Explain what you’ve built">
          <p>
            Review a job description and adopt a preparation plan to start
            grounded text practice.
          </p>
          <Link href="/jobs" className="button">
            Review a role
            <Icon name="arrow" />
          </Link>
        </Empty>
      )}
    </>
  );
}
export function InterviewPage({ interviewId }: { interviewId: string }) {
  const { s, act } = useWorkspace();
  const interview = s.interviews.find((i) => i.id === interviewId)!,
    job = s.jobs.find((j) => j.id === interview.job_id),
    module = s.modules.find((m) => m.id === interview.module_id),
    snapshot = s.snapshots.find((sn) => sn.id === interview.snapshot_id),
    qs = parse<string[]>(interview.questions),
    saved = interview.answers
      ? parse<{ values: string[]; assistance: string }>(interview.answers)
      : null,
    draft = s.interviewDrafts.find((d) => d.interview_id === interview.id),
    initial = draft
      ? parse<{ answers: string[]; assistance: string; index: number }>(
          draft.payload,
        )
      : null;
  const [index, setIndex] = useState(initial?.index || 0),
    [answers, setAnswers] = useState<string[]>(
      saved?.values || initial?.answers || qs.map(() => ""),
    ),
    [assistance, setAssistance] = useState(
      saved?.assistance || initial?.assistance || "unknown",
    ),
    [status, setStatus] = useState(draft ? "Draft saved" : ""),
    [hint, setHint] = useState(false);
  const changed = useRef(false),
    lastPayload = useRef("");
  async function save() {
    const payload = JSON.stringify({ answers, assistance, index });
    if (payload === lastPayload.current || saved) return true;
    setStatus("Saving draft…");
    try {
      await request({
        op: "interview.draft",
        interviewId: interview.id,
        answers,
        assistance: assistance as "none" | "notes" | "ai" | "unknown",
        index,
      });
      lastPayload.current = payload;
      setStatus("Draft saved");
      return true;
    } catch (e) {
      setStatus(
        e instanceof Error
          ? e.message
          : "Draft could not be saved. Retry before leaving.",
      );
      return false;
    }
  }
  useEffect(() => {
    if (!changed.current || saved) return;
    const timer = setTimeout(() => void save(), 700);
    return () => clearTimeout(timer);
  }, [answers, assistance, index]);
  async function exit() {
    if (await save()) location.href = "/interviews";
  }
  return (
    <>
      <PageHeader
        title="Interview practice"
        description="Explain the decisions behind your project."
      >
        <button className="secondary" onClick={() => void exit()}>
          Save & exit
        </button>
      </PageHeader>
      <div className="panel meta-strip">
        <span>
          <Icon name="user" />
          {job?.title}
        </span>
        <span>
          <Icon name="briefcase" />
          {qs[index].split(":")[0]}
        </span>
        <span>
          <Icon name="interview" />
          Question {index + 1} of {qs.length}
        </span>
        <span>
          <Icon name="circle" />
          {interview.mode === "coached" ? "Coached practice" : "Practice mode"}
        </span>
      </div>
      {saved && (
        <div className="notice">
          Saved · Ungraded practice. Review criteria and follow up with actual
          evidence.
        </div>
      )}
      <div className="content-with-aside interview-layout">
        <div>
          <h2 className="interview-question">{qs[index]}</h2>
          <p className="muted">
            State assumptions, describe your contribution, and explain a
            tradeoff. Use “No example yet” when you do not have one.
          </p>
          <section className="panel interview-answer">
            <label htmlFor="interview-answer">Your answer</label>
            {saved ? (
              <p className="pre-wrap">
                {answers[index] || "No answer recorded."}
              </p>
            ) : (
              <textarea
                id="interview-answer"
                value={answers[index]}
                rows={10}
                maxLength={8000}
                onChange={(e) => {
                  changed.current = true;
                  setAnswers(
                    answers.map((a, i) => (i === index ? e.target.value : a)),
                  );
                }}
              />
            )}
            <div className="row between">
              <small role="status">
                {saved
                  ? `Assistance: ${saved.assistance}`
                  : status || "Your draft stays local"}
              </small>
              <div className="row">
                {index > 0 && (
                  <button
                    className="secondary"
                    onClick={() => {
                      changed.current = true;
                      setIndex(index - 1);
                      setHint(false);
                    }}
                  >
                    <Icon name="back" />
                    Previous
                  </button>
                )}
                {index < qs.length - 1 ? (
                  <>
                    <button
                      className="secondary"
                      onClick={() => {
                        changed.current = true;
                        setIndex(index + 1);
                        setHint(false);
                      }}
                    >
                      Skip for now
                    </button>
                    <button
                      onClick={() => {
                        changed.current = true;
                        setIndex(index + 1);
                        setHint(false);
                      }}
                    >
                      Next question
                      <Icon name="arrow" />
                    </button>
                  </>
                ) : (
                  !saved && (
                    <button
                      disabled={answers.some((a) => !a.trim())}
                      onClick={() =>
                        void act({
                          op: "interview.submit",
                          interviewId: interview.id,
                          answers,
                          assistance: assistance as
                            | "none"
                            | "notes"
                            | "ai"
                            | "unknown",
                        })
                      }
                    >
                      Save interview and review prompts
                      <Icon name="arrow" />
                    </button>
                  )
                )}
              </div>
            </div>
          </section>
          {!saved && (
            <div className="field">
              <label htmlFor="assistance">
                Assistance used (self-declared)
              </label>
              <Select
                id="assistance"
                value={assistance}
                onChange={(e) => {
                  changed.current = true;
                  setAssistance(e.target.value);
                }}
              >
                <option value="unknown">Unknown / not declared</option>
                <option value="none">No help</option>
                <option value="notes">Notes or documentation</option>
                <option value="ai">AI or other coaching</option>
              </Select>
            </div>
          )}
          <details className="panel feedback-criteria" open={!!saved}>
            <summary>
              {saved ? "Review and follow up" : "What feedback covers"}
            </summary>
            <ul>
              {saved
                ? parse<{ criteria: string[] }>(
                    interview.feedback!,
                  ).criteria.map((c) => <li key={c}>{c}</li>)
                : [
                    "Technical reasoning",
                    "Grounded project evidence",
                    "Answer clarity",
                    "Uncertainty and follow-up checks",
                  ].map((c) => <li key={c}>{c}</li>)}
            </ul>
            <p className="muted">
              These are review prompts. No automatic conceptual grade is
              awarded.
            </p>
            {saved && (
              <Link href={`/jobs/${interview.job_id}`}>
                Return to requirement gaps and preparation
                <Icon name="arrow" />
              </Link>
            )}
          </details>
        </div>
        <div>
          {module && (
            <section className="panel">
              <h2>Your project context</h2>
              <p>
                {s.projects.find((p) => p.id === module.project_id)?.name}
                <span className="slash">/</span>
                {module.name}
              </p>
              <div className="file-links">
                {snapshot?.files.slice(0, 2).map((f) => (
                  <Link
                    className="file-link"
                    key={f.path}
                    href={moduleUrl(module)}
                  >
                    <Icon name="file" />
                    <code>{f.path}</code>
                  </Link>
                ))}
              </div>
              <Link href={moduleUrl(module)}>
                Review selected context
                <Icon name="arrow" />
              </Link>
            </section>
          )}
          {!saved && (
            <section className="panel">
              <h2>Need a nudge?</h2>
              {interview.mode === "coached" ? (
                <>
                  <p>
                    A hint is recorded as assistance with this practice attempt.
                  </p>
                  {hint ? (
                    <p className="notice">
                      Describe the context, your action, a tradeoff, a failure
                      case, and what you would validate. Separate your
                      contribution from agent assistance.
                    </p>
                  ) : (
                    <button
                      className="secondary full-width"
                      onClick={() => {
                        setHint(true);
                        setAssistance("ai");
                        changed.current = true;
                      }}
                    >
                      Show a hint
                    </button>
                  )}
                </>
              ) : (
                <p className="muted">
                  Coaching is off for this session. You can start a coached
                  practice from the preparation plan.
                </p>
              )}
            </section>
          )}
        </div>
      </div>
      <p className="footnote align-right">
        This is practice, not a credential.
      </p>
    </>
  );
}
