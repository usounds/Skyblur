import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SUITE_LABELS = {
  "e2e-webkit": "E2E (WebKit)",
  "e2e-smoke": "E2E Smoke (Chromium)",
  "e2e-mobile": "E2E Mobile (Chrome / Safari)",
};

const SUITE_ORDER = ["e2e-webkit", "e2e-smoke", "e2e-mobile"];
const MAX_SUMMARY_CHARS = 900_000;

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "0.0s";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const remSeconds = (seconds % 60).toFixed(1);
  return `${minutes}m ${remSeconds}s`;
}

function escapeMarkdownCell(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/[\r\n]+/g, " ")
    .trim();
}

function stripAnsi(value) {
  // Strip ANSI escape codes from Playwright error snippets before Markdown output.
  return String(value ?? "").replace(/\x1B\[[0-9;]*[A-Za-z]/g, "");
}

function collectTestsFromSuites(suites, parentTitles = [], out = []) {
  for (const suite of suites || []) {
    const nextTitles = suite.title ? [...parentTitles, suite.title] : parentTitles;
    for (const spec of suite.specs || []) {
      const fullTitle = [...nextTitles, spec.title].filter(Boolean).join(" › ");
      for (const test of spec.tests || []) {
        const results = test.results || [];
        const totalDuration = results.reduce((sum, result) => sum + (result.duration || 0), 0);
        const lastResult = results[results.length - 1];
        const firstError =
          lastResult?.error?.message ||
          lastResult?.errors?.[0]?.message ||
          results.find((r) => r.error?.message)?.error?.message ||
          "";
        out.push({
          file: spec.file || suite.file || "",
          line: spec.line,
          title: fullTitle || spec.title,
          projectName: test.projectName || "",
          status: test.status,
          duration: totalDuration,
          retries: Math.max(0, results.length - 1),
          errorMessage: stripAnsi(firstError).split(/\r?\n/).slice(0, 6).join("\n"),
        });
      }
    }
    if (suite.suites?.length) {
      collectTestsFromSuites(suite.suites, nextTitles, out);
    }
  }
  return out;
}

function summarizeReport(suiteKey, report) {
  const stats = report?.stats || {};
  const expected = Number(stats.expected || 0);
  const flaky = Number(stats.flaky || 0);
  const unexpected = Number(stats.unexpected || 0);
  const skipped = Number(stats.skipped || 0);
  const duration = Number(stats.duration || 0);
  const total = expected + flaky + unexpected + skipped;
  const tests = collectTestsFromSuites(report?.suites || []);

  const topErrors = (report?.errors || []).map((error) => ({
    file: "",
    line: undefined,
    title: "Top-level Playwright error",
    projectName: suiteKey,
    status: "unexpected",
    duration: 0,
    retries: 0,
    errorMessage: stripAnsi(error?.message || String(error)).split(/\r?\n/).slice(0, 6).join("\n"),
  }));

  const status =
    unexpected > 0 || topErrors.length > 0
      ? "Failed"
      : flaky > 0
        ? "Passed (Flaky)"
        : "Passed";

  return {
    suiteKey,
    label: SUITE_LABELS[suiteKey] || suiteKey,
    status,
    expected,
    flaky,
    unexpected,
    skipped,
    total,
    duration,
    tests: [...tests, ...topErrors],
  };
}

/**
 * Build a GitHub Actions step summary Markdown string from Playwright JSON reports
 * and optional screen coverage metadata.
 *
 * @param {{
 *   reports?: Array<{ suiteKey: string; report: Record<string, unknown> }>;
 *   screenCoverage?: {
 *     percent?: number;
 *     threshold?: number;
 *     coveredCount?: number;
 *     totalCount?: number;
 *     uncovered?: string[];
 *   } | null;
 * }} [options]
 * @returns {string}
 */
export function buildE2ESummaryMarkdown({ reports = [], screenCoverage = null } = {}) {
  const lines = ["## Frontend E2E Results", ""];

  if (reports.length === 0 && !screenCoverage) {
    lines.push("No E2E report files were generated.");
    return `${lines.join("\n")}\n`;
  }

  const summaries = reports.map(({ suiteKey, report }) => summarizeReport(suiteKey, report));

  if (summaries.length > 0) {
    lines.push("| Suite | Status | Passed | Flaky | Failed | Skipped | Total | Duration |");
    lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");

    let totalExpected = 0;
    let totalFlaky = 0;
    let totalUnexpected = 0;
    let totalSkipped = 0;
    let totalAll = 0;
    let totalDuration = 0;

    for (const item of summaries) {
      const icon = item.status === "Failed" ? "❌" : item.flaky > 0 ? "⚠️" : "✅";
      lines.push(
        `| ${escapeMarkdownCell(item.label)} | ${icon} ${item.status} | ${item.expected} | ${item.flaky} | ${item.unexpected} | ${item.skipped} | ${item.total} | ${formatDuration(item.duration)} |`,
      );
      totalExpected += item.expected;
      totalFlaky += item.flaky;
      totalUnexpected += item.unexpected;
      totalSkipped += item.skipped;
      totalAll += item.total;
      totalDuration += item.duration;
    }

    if (summaries.length > 1) {
      const totalStatus = totalUnexpected > 0 ? "❌ Failed" : totalFlaky > 0 ? "⚠️ Passed (Flaky)" : "✅ Passed";
      lines.push(
        `| **Total** | **${totalStatus}** | **${totalExpected}** | **${totalFlaky}** | **${totalUnexpected}** | **${totalSkipped}** | **${totalAll}** | **${formatDuration(totalDuration)}** |`,
      );
    }
    lines.push("");
  }

  if (screenCoverage) {
    const pct = Number(screenCoverage.percent ?? 0).toFixed(2);
    const threshold = Number(screenCoverage.threshold ?? 80);
    const coveredCount = Number(screenCoverage.coveredCount ?? 0);
    const totalCount = Number(screenCoverage.totalCount ?? 0);
    const passed = Number(screenCoverage.percent ?? 0) >= threshold;
    lines.push(
      `### E2E Screen Coverage: ${passed ? "✅" : "❌"} **${pct}%** (${coveredCount}/${totalCount}, threshold ${threshold}%)`,
    );
    if (Array.isArray(screenCoverage.uncovered) && screenCoverage.uncovered.length > 0) {
      lines.push("");
      lines.push("Uncovered scenarios:");
      for (const scenario of screenCoverage.uncovered) {
        lines.push(`- ${escapeMarkdownCell(scenario)}`);
      }
    }
    lines.push("");
  }

  const allTests = summaries.flatMap((item) =>
    item.tests.map((test) => ({ ...test, suiteLabel: item.label })),
  );

  const failedTests = allTests.filter((test) => test.status === "unexpected");
  if (failedTests.length > 0) {
    lines.push(`### Failed Tests (${failedTests.length})`);
    lines.push("");
    for (const test of failedTests.slice(0, 20)) {
      const location = test.file ? `${test.file}${test.line ? `:${test.line}` : ""}` : test.suiteLabel;
      lines.push(`- **${escapeMarkdownCell(test.title)}** (\`${escapeMarkdownCell(test.projectName)}\` · \`${escapeMarkdownCell(location)}\`)`);
      if (test.errorMessage) {
        lines.push("  ```text");
        lines.push(`  ${test.errorMessage.replace(/```/g, "'''").replace(/\n/g, "\n  ")}`);
        lines.push("  ```");
      }
    }
    lines.push("");
  }

  const flakyTests = allTests.filter((test) => test.status === "flaky");
  if (flakyTests.length > 0) {
    lines.push(`### Flaky Tests (${flakyTests.length})`);
    lines.push("");
    for (const test of flakyTests.slice(0, 20)) {
      lines.push(
        `- ${escapeMarkdownCell(test.title)} (\`${escapeMarkdownCell(test.projectName)}\`, retries: ${test.retries})`,
      );
    }
    lines.push("");
  }

  const slowestTests = [...allTests]
    .filter((test) => test.duration > 0)
    .sort((a, b) => b.duration - a.duration)
    .slice(0, 5);
  if (slowestTests.length > 0) {
    lines.push("<details>");
    lines.push("<summary>Slowest E2E tests (Top 5)</summary>");
    lines.push("");
    lines.push("| Test | Project | Duration |");
    lines.push("| --- | --- | ---: |");
    for (const test of slowestTests) {
      lines.push(
        `| ${escapeMarkdownCell(test.title)} | ${escapeMarkdownCell(test.projectName)} | ${formatDuration(test.duration)} |`,
      );
    }
    lines.push("");
    lines.push("</details>");
    lines.push("");
  }

  const markdown = lines.join("\n");
  if (markdown.length <= MAX_SUMMARY_CHARS) {
    return markdown;
  }
  return `${markdown.slice(0, MAX_SUMMARY_CHARS)}\n\n_(Summary truncated to stay within GitHub size limit)_\n`;
}

function loadJsonIfValid(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    console.warn(
      "Skipping unreadable JSON file %s: %s",
      filePath,
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

/**
 * Read Playwright JSON reports and screen coverage from a summary directory and
 * append the formatted summary to GITHUB_STEP_SUMMARY (or stdout).
 *
 * @param {{ summaryDir?: string; stepSummaryPath?: string }} [options]
 * @returns {string}
 */
export function writeGitHubE2ESummary({
  summaryDir = path.resolve(process.cwd(), ".e2e-summary"),
  stepSummaryPath = process.env.GITHUB_STEP_SUMMARY,
} = {}) {
  const reports = [];
  let screenCoverage = null;

  if (fs.existsSync(summaryDir)) {
    const entries = fs
      .readdirSync(summaryDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => entry.name);

    const ordered = [
      ...SUITE_ORDER.map((name) => `${name}.json`).filter((name) => entries.includes(name)),
      ...entries
        .filter((name) => name !== "screen-coverage.json" && !SUITE_ORDER.map((s) => `${s}.json`).includes(name))
        .sort((a, b) => a.localeCompare(b)),
    ];

    for (const fileName of ordered) {
      const suiteKey = fileName.replace(/\.json$/, "");
      const parsed = loadJsonIfValid(path.join(summaryDir, fileName));
      if (parsed) {
        reports.push({ suiteKey, report: parsed });
      }
    }

    if (entries.includes("screen-coverage.json")) {
      screenCoverage = loadJsonIfValid(path.join(summaryDir, "screen-coverage.json"));
    }
  }

  const markdown = buildE2ESummaryMarkdown({ reports, screenCoverage });
  if (stepSummaryPath) {
    fs.appendFileSync(stepSummaryPath, `${markdown}\n`, "utf8");
  } else {
    process.stdout.write(markdown);
  }
  return markdown;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeGitHubE2ESummary();
}
