// A pull request's review tier, and the CI jobs its paths need. WORKFLOW.md "Review tiers".
// Usage: node scripts/pr-tier.mjs <pr>          prints the tier, then its reasons
//        node scripts/pr-tier.mjs --jobs [<pr>]  prints job=true|false lines; no <pr>, every job
import { execFileSync } from "node:child_process";

export const TIERS = ["docs", "light", "standard", "deep"];
export const JOBS = ["frontend", "frontend-timing", "rust", "worktree-script"];

const USER_FILES_LINES = 20;
const LIGHT_LINES = 150;

const MACHINERY = [
  /^\.github\/workflows\//,
  /^\.github\/labels\.json$/,
  /^\.claude\/agents\//,
  /^\.claude\/skills\/(queue|deliver|review|steward)\//,
  /^\.claude\/settings\.json$/,
  /^scripts\/review-worktree\.sh$/,
  /^scripts\/pr-tier\.mjs$/,
  /^\.githooks\/commit-msg$/,
];
const POLICY = /^(docs\/(WORKFLOW|DEVELOPMENT)\.md|CONTRIBUTING\.md)$/;
const MIGRATION = /^src-tauri\/src\/db\/migrations\//;
const USER_FILES = /^src-tauri\/src\/(fs|jobs|db)\//;
const DOCS = [
  /^docs\//,
  /^(?!AGENTS\.md$|CLAUDE\.md$)[^/]+\.md$/,
  /^\.github\/ISSUE_TEMPLATE\//,
  /^\.github\/pull_request_template\.md$/,
];
const INTERFACE = /^(src\/(?!ipc\/)|tests\/)/;
const TEST = /(^|\/)tests\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const MANIFESTS = new Set(["package.json", "src-tauri/Cargo.toml"]);
const DEPENDENCY = /^([+-])\s*"?(@?[\w./-]+)"?\s*[:=]\s*(\{|"[\^~=]?\d)/;

const NODE = ["frontend", "frontend-timing", "worktree-script"];
const PAGE = ["frontend", "frontend-timing"];
const FFMPEG = /^scripts\/(fetch|check)-ffmpeg(\.test)?\.ps1$/;
// The pane, the bench and what runs them, beside ffmpeg and the install. DEVELOPMENT.md "Tests".
const PANE =
  /^src\/app\/pane\/|^src\/dev\/(set-bench|media|test-setup)\.tsx?$|^src\/styles\/|^tests\/(footage|browser)\.ts$|^vitest\.config\.ts$/;
const JOB_RULES = [
  [/^docs\/|^[^/]+\.md$|^LICENSE$/, []],
  [/^\.github\/(ISSUE_TEMPLATE\/|pull_request_template\.md$|labels\.json$)/, []],
  [/^\.claude\/.+\.md$/, []],
  [/^scripts\/pr-tier(\.test)?\.mjs$/, JOBS],
  [/^\.githooks\/|^scripts\/[^/]+\.test\.mjs$/, []],
  [/^scripts\/check-docs\.mjs$|^scripts\/update-latest\.ps1$/, []],
  [/^scripts\/check-bundle\.mjs$/, ["frontend"]],
  [/^biome\.json$|^lint\//, []],
  [/^src\/ipc\/|^tests\/fixtures\//, ["frontend", "rust"]],
  [
    /^src\/.+\.timing\.test\.tsx?$|^src\/dev\/frame-rate\.ts$|^vitest\.timing\.config\.ts$/,
    ["frontend-timing"],
  ],
  [/^src\/.+\.perf\.test\.tsx?$|^vitest\.perf\.config\.ts$/, []],
  [/^src\/.+\.test\.tsx?$|^tests\/e2e\/|^playwright\.config\.ts$/, ["frontend"]],
  [PANE, PAGE],
  [/^(src|tests)\/|^index\.html$|^tsconfig\.json$/, ["frontend"]],
  [/^package\.json$/, [...NODE, "rust"]],
  [/^(pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|vite\.config\.ts)$/, NODE],
  [/^src-tauri\/|^\.cargo\//, ["rust"]],
  [FFMPEG, ["rust", "frontend-timing"]],
  [/^scripts\/review-worktree(\.test)?\.sh$/, ["worktree-script"]],
];

const changedLines = (file) => Math.max(file.additions, file.deletions);
const pathsOf = (file) => [file.filename, file.previous_filename].filter(Boolean);
const reshapes = (file) => !["modified", "changed", "unchanged"].includes(file.status);

function addedDependencies(patch) {
  const added = new Set();
  const removed = new Set();
  for (const line of patch.split("\n")) {
    const match = line.match(DEPENDENCY);
    if (match) (match[1] === "+" ? added : removed).add(match[2]);
  }
  return [...added].filter((name) => !removed.has(name));
}

/** files: GitHub's pull request files (filename, status, additions, deletions, patch). */
export function tierOf(files, labels = []) {
  let tier = "docs";
  const reasons = [];
  const raise = (to, why) => {
    if (TIERS.indexOf(to) > TIERS.indexOf(tier)) tier = to;
    reasons.push([to, why]);
  };
  let userFileLines = 0;
  let interfaceLines = 0;

  for (const file of files) {
    const paths = pathsOf(file);
    const any = (test) => paths.some((path) => test(path));
    const test = any((path) => TEST.test(path));
    if (any((path) => MACHINERY.some((re) => re.test(path)))) {
      raise("deep", `${file.filename} is review or CI machinery`);
    } else if (any((path) => POLICY.test(path))) {
      raise(
        "standard",
        `${file.filename} sets how pull requests are built, reviewed or followed up`,
      );
    } else if (any((path) => MIGRATION.test(path))) {
      raise("deep", `${file.filename} is a migration`);
    } else if (any((path) => USER_FILES.test(path))) {
      raise("standard", `${file.filename} handles the user's files or the index`);
      if (reshapes(file)) raise("deep", `${file.filename} is ${file.status}`);
      if (!test) userFileLines += changedLines(file);
    } else if (paths.every((path) => DOCS.some((re) => re.test(path)))) {
      continue;
    } else if (paths.every((path) => INTERFACE.test(path))) {
      raise("light", `${file.filename} is interface code`);
      if (test) continue;
      interfaceLines += changedLines(file);
      if (reshapes(file)) raise("standard", `${file.filename} is ${file.status}`);
    } else {
      raise("standard", `${file.filename} is outside the docs and interface paths`);
    }
    if (MANIFESTS.has(file.filename)) {
      if (file.patch === undefined && file.additions > 0) {
        raise("deep", `${file.filename} changed too much to tell whether it adds a dependency`);
      }
      for (const name of addedDependencies(file.patch ?? "")) {
        raise("deep", `${file.filename} adds the dependency ${name}`);
      }
    }
  }

  if (userFileLines > USER_FILES_LINES) {
    raise("deep", `${userFileLines} changed lines in file-handling or index code`);
  }
  if (interfaceLines > LIGHT_LINES) {
    raise("standard", `${interfaceLines} changed lines of interface code`);
  }
  for (const label of labels) {
    const labelled = label.match(/^tier:(\w+)$/)?.[1];
    if (TIERS.includes(labelled)) raise(labelled, `labelled ${label}`);
  }
  const why = reasons.filter(([at]) => at === tier).map(([, reason]) => reason);
  return { tier, reasons: why.length ? why : ["every path is docs"] };
}

/** Which of JOBS the changed paths need; a path no rule knows needs every one. */
export function jobsOf(files) {
  const needed = new Set();
  for (const path of files.flatMap(pathsOf)) {
    const rule = JOB_RULES.find(([re]) => re.test(path));
    for (const job of rule ? rule[1] : JOBS) needed.add(job);
  }
  return Object.fromEntries(JOBS.map((job) => [job, needed.has(job)]));
}

function gh(...args) {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28 });
}

function pullRequestFiles(pr) {
  const out = gh(
    "api",
    "--paginate",
    `repos/{owner}/{repo}/pulls/${pr}/files`,
    "--jq",
    ".[]|tojson",
  );
  return out.split("\n").filter(Boolean).map(JSON.parse);
}

function pullRequestLabels(pr) {
  const out = gh("api", `repos/{owner}/{repo}/issues/${pr}/labels`, "--jq", ".[].name");
  return out.split("\n").filter(Boolean);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const jobs = args[0] === "--jobs";
  const pr = jobs ? args[1] : args[0];
  if (pr !== undefined && !/^\d+$/.test(pr)) {
    console.error("usage: node scripts/pr-tier.mjs <pr> | --jobs [<pr>]");
    process.exit(2);
  }
  if (jobs) {
    const needed = pr ? jobsOf(pullRequestFiles(pr)) : null;
    for (const job of JOBS) console.log(`${job}=${needed ? needed[job] : true}`);
  } else if (pr) {
    const { tier, reasons } = tierOf(pullRequestFiles(pr), pullRequestLabels(pr));
    console.log([tier, ...reasons.map((reason) => `- ${reason}`)].join("\n"));
  } else {
    console.error("usage: node scripts/pr-tier.mjs <pr> | --jobs [<pr>]");
    process.exit(2);
  }
}
