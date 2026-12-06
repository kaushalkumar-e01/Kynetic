import { lstat, opendir, realpath } from "node:fs/promises";
import { extname, join } from "node:path";
import type { LearningService } from "../modules/service";
import type { FileSnapshot } from "../modules/types";
import { digest, DomainError, capture, projectRoot, isExcluded } from "./files";
import { json, type Store } from "./db";

const source =
  /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|cs|cpp|cc|cxx|c|h|hpp|swift|rb|php|vue|svelte|dart|exs?|sql|html|css)$/i;
const skipped =
  /^(?:tests?|__tests__|__pycache__|\.venv|venv|env|fixtures|coverage|target|out|bin|obj|generated|third[-_]party|examples?|docs?|migrations?|assets|public|private|config|scripts|storybook-static|playwright-report|test-results|tmp|temp)$/i;
const privateFile =
  /(?:^|[._-])(?:credentials?|secrets?|tokens?|passwords?|keys?)(?:[._-]|$)|(?:\.test|\.spec|\.config|\.min|\.gen|\.d|_test)\.|^next-env\.d\.ts$|\.(?:lock|map|snap)$/i;
const wrappers =
  /^(?:src|lib|include|app|apps|packages|services|features|modules|domains|internal|cmd|components|pages|routes|controllers|models|views|utils|core)$/i;
const support =
  /^(?:main|index|app|mod|lib|init|page|layout|route|routes|types|utils|helpers|config|constants|style|styles|globals|global|base|common|shared|middleware|test|contracts)$/i;
const roles = new Map([
  ["frontend", "Frontend"],
  ["client", "Frontend"],
  ["web", "Frontend"],
  ["ui", "UI Components"],
  ["backend", "Backend"],
  ["server", "Backend"],
  ["api", "API & Routing"],
  ["ai", "AI"],
  ["agent", "AI & Agents"],
  ["agents", "AI & Agents"],
  ["ml", "Machine Learning"],
  ["worker", "Worker"],
  ["workers", "Workers"],
  ["mcp", "MCP Integration"],
]);
const titles = new Map([
  ["api", "API"],
  ["ai", "AI"],
  ["ui", "UI"],
  ["oauth", "OAuth"],
  ["db", "Database"],
  ["mcp", "MCP"],
]);
const words = (part: string) =>
  part
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

function title(part: string) {
  return words(part)
    .map(
      (word) =>
        titles.get(word.toLowerCase()) || word[0].toUpperCase() + word.slice(1),
    )
    .join(" ");
}

type AnalyzedFile = {
  path: string;
  file: FileSnapshot;
  imports: string[];
  externals: string[];
  symbols: string[];
  inDegree: number;
};

function extractCodeMetadata(path: string, content: string) {
  const rawImports: string[] = [];
  const externals = new Set<string>();
  const symbols: string[] = [];

  // JS/TS imports & requires
  for (const m of content.matchAll(
    /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g,
  )) {
    const spec = m[1] || m[2];
    if (!spec) continue;
    if (spec.startsWith(".")) rawImports.push(spec);
    else externals.add(spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/"));
  }
  // Python imports
  if (path.endsWith(".py")) {
    for (const m of content.matchAll(
      /^\s*(?:from\s+([.\w]+)\s+import|import\s+([\w.]+))/gm,
    )) {
      const mod = m[1] || m[2];
      if (!mod) continue;
      if (mod.startsWith(".")) rawImports.push(mod);
      else externals.add(mod.split(".")[0]);
    }
  }
  // Symbols across TS/JS, Python, Go, Rust, SQL
  for (const m of content.matchAll(
    /(?:^|\n)\s*(?:export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|type|interface)\s+([A-Za-z_]\w*)|(?:def|class|func|fn)\s+([A-Za-z_]\w*)|CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_]\w*))/g,
  )) {
    const sym = m[1] || m[2] || m[3];
    if (sym && sym.length > 2 && !symbols.includes(sym)) {
      symbols.push(sym);
      if (symbols.length >= 8) break;
    }
  }
  void path;
  return { rawImports, externals: [...externals].slice(0, 6), symbols };
}

function resolveImport(fromPath: string, spec: string, knownPaths: Set<string>) {
  if (spec.startsWith(".") && !spec.includes("/")) {
    // Python relative import like ".foo"
    const clean = spec.replace(/^\.+/, "");
    if (!clean) return null;
    const baseDir = fromPath.split("/").slice(0, -1).join("/");
    for (const ext of [".py", "/__init__.py"]) {
      const candidate = baseDir ? `${baseDir}/${clean.replace(/\./g, "/")}${ext}` : `${clean.replace(/\./g, "/")}${ext}`;
      if (knownPaths.has(candidate)) return candidate;
    }
    return null;
  }
  const parts = fromPath.split("/").slice(0, -1);
  for (const seg of spec.split("/")) {
    if (seg === "." || !seg) continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  const base = parts.join("/");
  const extensions = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", "/index.ts", "/index.tsx", "/index.js"];
  for (const ext of extensions) {
    if (knownPaths.has(base + ext)) return base + ext;
  }
  return null;
}

function classifyByContent(path: string, file: AnalyzedFile): string | null {
  const lower = path.toLowerCase();
  const content = file.file.content;
  const exts = file.externals.join(" ").toLowerCase();

  if (
    /(?:^|\/)(?:auth|login|oauth|session|rbac|permission)[^/]*\./i.test(lower) ||
    /\b(?:passport|next-auth|@clerk|jsonwebtoken)\b/i.test(exts)
  )
    return "Authentication";
  if (
    /(?:^|\/)(?:db|database|store|prisma|drizzle|sqlite|postgres|repository|schema)[^/]*\./i.test(lower) ||
    /\b(?:node:sqlite|sqlite3|better-sqlite3|pg|mysql2|prisma|drizzle-orm|mongoose|sqlalchemy)\b/i.test(exts)
  )
    return "Database & Storage";
  if (
    /(?:^|\/)(?:route|routes|router|controller|api|endpoint|server|runtime|mcp)[^/]*\./i.test(lower) ||
    /\b(?:express|fastify|hono|fastapi|flask|@modelcontextprotocol)\b/i.test(exts)
  )
    return "API & Server";
  if (
    /(?:^|\/)(?:ai|llm|agent|agents|gateway|prompt|embedding|model)[^/]*\./i.test(lower) ||
    /\b(?:openai|@anthropic-ai|@google\/generative-ai)\b/i.test(exts)
  )
    return "AI & Agents";
  if (
    /\.(?:tsx|jsx|vue|svelte|css)$/i.test(lower) ||
    /\b(?:react|react-dom|vue|svelte)\b/i.test(exts)
  )
    return "UI Components";
  if (/(?:^|\/)(?:worker|queue|job|cron|scheduler)[^/]*\./i.test(lower))
    return "Workers & Jobs";
  if (/\bCREATE\s+TABLE\b/i.test(content)) return "Database & Storage";
  return null;
}

function feature(path: string, topFolders: Set<string>, analyzed?: AnalyzedFile) {
  const segments = path.split("/");
  const file = segments.pop()!;
  const stem = file.slice(0, -extname(file).length);
  const root = segments[0]?.toLowerCase();
  const second = segments[1]?.toLowerCase();

  // 1. Monorepo app/service/package boundaries
  if (root && /^(apps|services|packages)$/.test(root) && segments[1])
    return title(segments[1]);

  // 2. Explicit feature/domain subdirectories (e.g. src/features/invoices/*)
  const explicitFeature = segments.findIndex((part) =>
    /^(features|modules|domains)$/i.test(part),
  );
  const explicitName =
    explicitFeature >= 0 ? segments[explicitFeature + 1] : undefined;
  if (explicitName && !wrappers.test(explicitName)) return title(explicitName);

  // 3. Explicit top-level architectural layer (frontend/, backend/, ai/, worker/)
  const layer =
    root && roles.get(root)
      ? roles.get(root)
      : second && wrappers.test(root)
        ? roles.get(second)
        : undefined;
  if (layer) return layer;

  // 4. Root-level role files (e.g., worker.ts)
  if (!segments.length) {
    for (const part of [stem.toLowerCase(), words(stem)[0]?.toLowerCase()]) {
      if (!part) continue;
      if (topFolders.has(part)) return title(part);
      const role = roles.get(part);
      if (role) return role;
    }
    if (support.test(stem)) return "";
  }

  // 5. UI / component directories
  if (
    segments.some((s) => /^(components|views|pages)$/i.test(s)) ||
    /^(?:app|pages|components)$/.test(root || "")
  ) {
    if (segments.some((s) => /^api$/i.test(s))) return "API & Server";
    return "UI Components";
  }

  // 6. Content-based architectural role classification
  if (analyzed) {
    const byContent = classifyByContent(path, analyzed);
    if (byContent) return byContent;
  }

  // 7. Meaningful non-wrapper folder (avoid turning every file in src/modules/ into its own module)
  const folder = segments.find(
    (part) => !wrappers.test(part) && !/^[[(]/.test(part),
  );
  if (folder) return title(folder);

  // 8. Remaining files under src/modules or src/lib/core -> group as Core Logic rather than 1 module per file
  if (segments.some((s) => /^(modules|domains|core|services)$/i.test(s)))
    return "Core Business Logic";

  if (support.test(stem)) return "";
  return "";
}

function fileImportance(f: AnalyzedFile): number {
  let score = f.inDegree * 10;
  const lower = f.path.toLowerCase();
  if (/(?:index|main|app|server|service|runtime|schema|routes?)\./.test(lower))
    score += 15;
  if (/\.(?:css|h|hpp|sql)$/.test(lower)) score -= 10;
  if (/types\.|contracts\./.test(lower)) score -= 5;
  score += Math.min(f.symbols.length, 6);
  return score;
}

function describeModule(name: string, files: AnalyzedFile[]): string {
  const symbols = [...new Set(files.flatMap((f) => f.symbols))].slice(0, 4);
  const externals = [...new Set(files.flatMap((f) => f.externals))].slice(0, 4);
  const samplePaths = files.slice(0, 3).map((f) => f.path.split("/").at(-1));
  const parts: string[] = [];
  if (files.length === 1) {
    parts.push(`${name} module defined in ${files[0].path}`);
  } else {
    parts.push(
      `${name} module spanning ${files.length} source files (including ${samplePaths.join(", ")})`,
    );
  }
  if (symbols.length) parts.push(`key symbols: ${symbols.join(", ")}`);
  if (externals.length) parts.push(`uses ${externals.join(", ")}`);
  return `${parts.join("; ")}.`.slice(0, 400);
}

async function discover(root: string, signal: AbortSignal) {
  if ((await projectRoot(root)) !== root)
    throw new DomainError(
      "The project folder changed. Connect its current location.",
    );
  const queue = [""];
  const paths: string[] = [];
  let visited = 0;
  let limited = false;
  for (const dir of queue) {
    signal.throwIfAborted();
    const location = join(root, dir);
    if ((await realpath(location)) !== location) continue;
    const entries = await opendir(location);
    const children: string[] = [];
    for await (const entry of entries) {
      signal.throwIfAborted();
      if (++visited > 6000) {
        limited = true;
        break;
      }
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (
        entry.name.startsWith(".") ||
        /[\\\p{Cc}]/u.test(entry.name) ||
        path.length > 500 ||
        isExcluded(path)
      )
        continue;
      if (entry.isDirectory() && !skipped.test(entry.name)) {
        if (dir.split("/").length < 9) children.push(path);
        else limited = true;
      }
      if (
        entry.isFile() &&
        source.test(entry.name) &&
        !privateFile.test(entry.name)
      )
        paths.push(path);
    }
    if (visited > 6000) break;
    queue.push(...children.sort());
  }
  const topFolders = new Set(
    paths
      .flatMap((path) => path.split("/").slice(0, -1))
      .map((part) => part.toLowerCase()),
  );
  const sortedPaths = paths.sort(
    (a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b),
  );
  const knownPaths = new Set(sortedPaths);
  const analyzedMap = new Map<string, AnalyzedFile>();
  const rawImportMap = new Map<string, string[]>();

  for (const path of sortedPaths.slice(0, 400)) {
    signal.throwIfAborted();
    try {
      const info = await lstat(join(root, path));
      if (!info.isFile() || info.size > 48_000) continue;
      const [file] = await capture(root, [path]);
      if (!file.content.trim() || Buffer.byteLength(file.content) > 48_000)
        continue;
      const meta = extractCodeMetadata(path, file.content);
      rawImportMap.set(path, meta.rawImports);
      analyzedMap.set(path, {
        path,
        file,
        imports: [],
        externals: meta.externals,
        symbols: meta.symbols,
        inDegree: 0,
      });
    } catch (error) {
      if (
        !(
          error instanceof DomainError ||
          error instanceof TypeError ||
          (error as NodeJS.ErrnoException).code === "ENOENT"
        )
      )
        throw error;
    }
  }
  if (sortedPaths.length > 400) limited = true;

  for (const [path, specs] of rawImportMap) {
    const entry = analyzedMap.get(path);
    if (!entry) continue;
    for (const spec of specs) {
      const target = resolveImport(path, spec, knownPaths);
      if (target && target !== path && analyzedMap.has(target)) {
        entry.imports.push(target);
        analyzedMap.get(target)!.inDegree++;
      }
    }
  }

  const grouped = new Map<string, AnalyzedFile[]>();
  const ungrouped: AnalyzedFile[] = [];
  const pathToModule = new Map<string, string>();
  for (const path of sortedPaths) {
    const item = analyzedMap.get(path);
    if (!item) continue;
    const name = feature(path, topFolders, item).slice(0, 100);
    if (!name) {
      ungrouped.push(item);
      continue;
    }
    const group = grouped.get(name) || [];
    group.push(item);
    grouped.set(name, group);
    pathToModule.set(path, name);
  }

  // Assign ungrouped files (helpers/entrypoints) to the module that imports them most.
  const leftover: AnalyzedFile[] = [];
  for (const item of ungrouped) {
    const counts = new Map<string, number>();
    for (const [, caller] of analyzedMap) {
      if (caller.imports.includes(item.path)) {
        const modName = pathToModule.get(caller.path);
        if (modName) counts.set(modName, (counts.get(modName) || 0) + 1);
      }
    }
    for (const target of item.imports) {
      const modName = pathToModule.get(target);
      if (modName) counts.set(modName, (counts.get(modName) || 0) + 1);
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (best && grouped.has(best)) {
      grouped.get(best)!.push(item);
      pathToModule.set(item.path, best);
    } else {
      leftover.push(item);
    }
  }

  if (leftover.length) {
    if (!grouped.size) {
      const entry = leftover[0].path;
      grouped.set(
        /\.(?:html|css|tsx|jsx)$/.test(entry) ? "Frontend" : "Application",
        leftover,
      );
    } else if (grouped.size === 1) {
      grouped.values().next().value!.push(...leftover);
    } else {
      grouped.set("Core Application", leftover);
    }
  }

  const modules: { name: string; purpose: string; files: FileSnapshot[] }[] = [];
  for (const [name, candidates] of [...grouped].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (modules.length === 100) {
      limited = true;
      break;
    }
    const selected: AnalyzedFile[] = [];
    let bytes = 0;
    // Prioritize important/imported implementation files within the 48 KB / 8-file snapshot budget.
    candidates.sort(
      (a, b) =>
        fileImportance(b) - fileImportance(a) || a.path.localeCompare(b.path),
    );
    for (const candidate of candidates.slice(0, 24)) {
      signal.throwIfAborted();
      if (selected.length === 8) break;
      const size = Buffer.byteLength(candidate.file.content);
      if (bytes + size > 48_000) continue;
      selected.push(candidate);
      bytes += size;
    }
    if (!selected.length) continue;
    const files = selected.map((s) => s.file);
    let finalName = name;
    if (name === "Application") {
      const content = files.map((file) => file.content).join("\n");
      const backend =
        /(?:\bfrom\s+(?:flask|fastapi|django)\b|\b(?:Flask|FastAPI|express|createServer)\s*\(|"net\/http")/.test(
          content,
        );
      const frontend =
        /\b(?:createRoot|hydrateRoot)\s*\(|from\s+['"](?:react-dom|vue|svelte)(?:\/|['"])/.test(
          content,
        );
      if (backend) finalName = "Backend";
      else if (frontend) finalName = "Frontend";
    }
    const purpose =
      finalName === "Application" && selected.length <= 2
        ? `${describeModule(finalName, selected)} Project structure is minimal or flat, so files are grouped together.`
        : describeModule(finalName, selected);
    modules.push({ name: finalName, purpose, files });
  }
  signal.throwIfAborted();
  if ((await projectRoot(root)) !== root)
    throw new DomainError(
      "The project folder changed during analysis. Try again.",
    );
  return { modules, limited };
}

export type ProjectAnalysisState = {
  project_id: string;
  status: "queued" | "running" | "ready" | "failed" | "cancelled";
  notice: string | null;
};

export class ProjectAnalysis {
  private active?: { projectId: string; controller: AbortController };
  private pending?: Promise<void>;
  private stopping = false;
  constructor(
    readonly store: Store,
    readonly learning: LearningService,
  ) {}

  recover() {
    this.store.run(
      "UPDATE project_analysis SET status='failed',notice='Analysis was interrupted. Try again.' WHERE status='running'",
    );
    this.dispatch();
  }

  queue(projectId: string) {
    this.learning.project(projectId);
    this.store.run(
      `INSERT INTO project_analysis (project_id,status) VALUES (?,'queued')
      ON CONFLICT(project_id) DO UPDATE SET status='queued',notice=NULL
      WHERE status NOT IN ('queued','running')`,
      projectId,
    );
    this.dispatch();
    return { id: projectId };
  }

  cancel(projectId: string) {
    this.store.run(
      "UPDATE project_analysis SET status='cancelled',notice=NULL WHERE project_id=? AND status IN ('queued','running')",
      projectId,
    );
    if (this.active?.projectId === projectId) this.active.controller.abort();
    return { ok: true };
  }

  private dispatch() {
    if (this.stopping || this.pending) return;
    const row = this.store.one<ProjectAnalysisState & { module_ids: string }>(
      "SELECT * FROM project_analysis WHERE status='queued' ORDER BY rowid LIMIT 1",
    );
    if (!row) return;
    const projectId = row.project_id;
    const controller = new AbortController();
    this.active = { projectId, controller };
    this.store.run(
      "UPDATE project_analysis SET status='running' WHERE project_id=?",
      projectId,
    );
    this.pending = this.run(
      projectId,
      row.module_ids,
      controller.signal,
    ).finally(() => {
      this.active = undefined;
      this.pending = undefined;
      this.dispatch();
    });
  }

  private async run(projectId: string, recorded: string, signal: AbortSignal) {
    try {
      const project = this.learning.project(projectId);
      const { modules, limited } = await discover(project.root, signal);
      const previous = new Map(
        Object.entries(json<Record<string, string>>(recorded)),
      );
      const next = new Map(limited ? previous : []);
      this.store.transaction(() => {
        let omitted = limited;
        for (const { name, purpose, files } of modules) {
          const key = name.toLowerCase();
          const moduleId = previous.get(key);
          if (moduleId) {
            const module = this.learning.module(moduleId);
            if (
              digest(files) !==
              digest(json(this.learning.snapshot(module.snapshot_id!).files))
            )
              this.learning.refreshModule(module, files);
            if (
              module.purpose !== purpose &&
              module.purpose.startsWith("Source identified for ")
            )
              this.store.run(
                "UPDATE modules SET purpose=? WHERE id=?",
                purpose,
                moduleId,
              );
            if (module.archived)
              this.store.run(
                "UPDATE modules SET archived=0,revision=revision+1 WHERE id=?",
                moduleId,
              );
            next.set(key, moduleId);
          } else {
            const existing = this.store.all<{ id: string; name: string }>(
              "SELECT id,name FROM modules WHERE project_id=?",
              projectId,
            );
            const same = existing.find(
              (module) => module.name.toLowerCase() === key,
            );
            if (same) continue;
            if (existing.length >= 100) {
              omitted = true;
              continue;
            }
            next.set(
              key,
              this.learning.saveModule(projectId, name, purpose, files).id,
            );
          }
        }
        for (const [key, moduleId] of previous)
          if (!next.has(key))
            this.store.run(
              "UPDATE modules SET archived=1,revision=revision+1 WHERE id=? AND archived=0",
              moduleId,
            );
        // Keep archived identities so a returning feature can reuse its history.
        this.store.run(
          "UPDATE project_analysis SET status='ready',module_ids=?,notice=? WHERE project_id=?",
          JSON.stringify(Object.fromEntries([...previous, ...next])),
          omitted
            ? "Analysis reached its scan limit. Some modules may be missing."
            : null,
          projectId,
        );
      });
    } catch (error) {
      if (!signal.aborted)
        this.store.run(
          "UPDATE project_analysis SET status='failed',notice=? WHERE project_id=?",
          error instanceof DomainError
            ? error.message
            : "Could not read the project folder. Check its location and permissions, then try again.",
          projectId,
        );
    }
  }

  async idle() {
    while (this.pending) await this.pending;
  }

  async stop() {
    this.stopping = true;
    if (this.active) this.cancel(this.active.projectId);
    await this.idle();
  }

  view() {
    return this.store.all<ProjectAnalysisState>(
      "SELECT project_id,status,notice FROM project_analysis",
    );
  }
}
