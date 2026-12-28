import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildE2ESummaryMarkdown, writeGitHubE2ESummary } from "../../../scripts/e2e-github-summary.mjs";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("e2e-github-summary", () => {
  it("formats passing, flaky, and failed suites alongside screen coverage", () => {
    const markdown = buildE2ESummaryMarkdown({
      reports: [
        {
          suiteKey: "e2e-webkit",
          report: {
            stats: { expected: 203, unexpected: 1, flaky: 0, skipped: 0, duration: 192000 },
            errors: [],
            suites: [
              {
                title: "e2e/content-security-policy.spec.ts",
                file: "e2e/content-security-policy.spec.ts",
                column: 1,
                line: 1,
                specs: [
                  {
                    title: "legitimate scripts hydrate and interactive UI works under CSP",
                    file: "e2e/content-security-policy.spec.ts",
                    line: 21,
                    column: 1,
                    ok: false,
                    tags: [],
                    id: "spec-1",
                    tests: [
                      {
                        projectName: "webkit",
                        projectId: "webkit",
                        status: "unexpected",
                        expectedStatus: "passed",
                        timeout: 60000,
                        annotations: [],
                        results: [
                          {
                            workerIndex: 0,
                            parallelIndex: 0,
                            status: "timedOut",
                            duration: 20000,
                            retry: 0,
                            startTime: "2026-12-28T08:00:00Z",
                            attachments: [],
                            annotations: [],
                            stdout: [],
                            stderr: [],
                            errors: [],
                            error: {
                              message: "\u001b[31mTimeout: 20000ms\u001b[39m\nCall log:\n  - waiting for dialog",
                            },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
        {
          suiteKey: "e2e-smoke",
          report: {
            stats: { expected: 3, unexpected: 0, flaky: 1, skipped: 0, duration: 3200 },
            errors: [],
            suites: [
              {
                title: "e2e/oauth-xrpc.spec.ts",
                file: "e2e/oauth-xrpc.spec.ts",
                column: 1,
                line: 1,
                specs: [
                  {
                    title: "home start opens console",
                    file: "e2e/oauth-xrpc.spec.ts",
                    line: 450,
                    column: 1,
                    ok: true,
                    tags: [],
                    id: "spec-2",
                    tests: [
                      {
                        projectName: "chromium",
                        projectId: "chromium",
                        status: "flaky",
                        expectedStatus: "passed",
                        timeout: 60000,
                        annotations: [],
                        results: [
                          {
                            workerIndex: 0,
                            parallelIndex: 0,
                            status: "failed",
                            duration: 1500,
                            retry: 0,
                            startTime: "2026-12-28T08:00:00Z",
                            attachments: [],
                            annotations: [],
                            stdout: [],
                            stderr: [],
                            errors: [],
                            error: undefined,
                          },
                          {
                            workerIndex: 0,
                            parallelIndex: 0,
                            status: "passed",
                            duration: 1700,
                            retry: 1,
                            startTime: "2026-12-28T08:00:02Z",
                            attachments: [],
                            annotations: [],
                            stdout: [],
                            stderr: [],
                            errors: [],
                            error: undefined,
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      ],
      screenCoverage: {
        percent: 80,
        threshold: 80,
        coveredCount: 8,
        totalCount: 10,
        uncovered: ["home start opens login modal", "settings unauthenticated redirect"],
      },
    });

    expect(markdown).toContain("## Frontend E2E Results");
    expect(markdown).toContain("| E2E (WebKit) | ❌ Failed | 203 | 0 | 1 | 0 | 204 | 3m 12.0s |");
    expect(markdown).toContain("| E2E Smoke (Chromium) | ⚠️ Passed (Flaky) | 3 | 1 | 0 | 0 | 4 | 3.2s |");
    expect(markdown).toContain("| **Total** | **❌ Failed** | **206** | **1** | **1** | **0** | **208** | **3m 15.2s** |");
    expect(markdown).toContain("### E2E Screen Coverage: ✅ **80.00%** (8/10, threshold 80%)");
    expect(markdown).toContain("- home start opens login modal");
    expect(markdown).toContain("### Failed Tests (1)");
    expect(markdown).toContain("Timeout: 20000ms");
    expect(markdown).not.toContain("\u001b[31m");
    expect(markdown).toContain("### Flaky Tests (1)");
    expect(markdown).toContain("Slowest E2E tests (Top 5)");
  });

  it("reads JSON files in suite order and appends to GITHUB_STEP_SUMMARY", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skyblur-e2e-summary-"));
    tempDirs.push(dir);
    const summaryDir = path.join(dir, ".e2e-summary");
    fs.mkdirSync(summaryDir);
    const stepSummaryPath = path.join(dir, "step-summary.md");

    fs.writeFileSync(
      path.join(summaryDir, "e2e-smoke.json"),
      JSON.stringify({ stats: { expected: 4, unexpected: 0, flaky: 0, skipped: 0, duration: 2900 }, suites: [], errors: [] }),
    );
    fs.writeFileSync(
      path.join(summaryDir, "e2e-webkit.json"),
      JSON.stringify({ stats: { expected: 204, unexpected: 0, flaky: 0, skipped: 0, duration: 185000 }, suites: [], errors: [] }),
    );
    fs.writeFileSync(
      path.join(summaryDir, "screen-coverage.json"),
      JSON.stringify({ percent: 80, threshold: 80, coveredCount: 8, totalCount: 10, uncovered: [] }),
    );

    writeGitHubE2ESummary({ summaryDir, stepSummaryPath });
    const written = fs.readFileSync(stepSummaryPath, "utf8");

    expect(written.indexOf("E2E (WebKit)")).toBeLessThan(written.indexOf("E2E Smoke (Chromium)"));
    expect(written).toContain("| **Total** | **✅ Passed** | **208** | **0** | **0** | **0** | **208** | **3m 7.9s** |");
  });

  it("sorts additional custom suite JSON files alphabetically", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skyblur-e2e-custom-order-"));
    tempDirs.push(dir);
    const summaryDir = path.join(dir, ".e2e-summary");
    fs.mkdirSync(summaryDir);
    const stepSummaryPath = path.join(dir, "step-summary.md");

    fs.writeFileSync(
      path.join(summaryDir, "z-extra.json"),
      JSON.stringify({ stats: { expected: 1, unexpected: 0, flaky: 0, skipped: 0, duration: 100 }, suites: [], errors: [] }),
    );
    fs.writeFileSync(
      path.join(summaryDir, "a-extra.json"),
      JSON.stringify({ stats: { expected: 2, unexpected: 0, flaky: 0, skipped: 0, duration: 200 }, suites: [], errors: [] }),
    );

    writeGitHubE2ESummary({ summaryDir, stepSummaryPath });
    const written = fs.readFileSync(stepSummaryPath, "utf8");
    expect(written.indexOf("a-extra")).toBeLessThan(written.indexOf("z-extra"));
  });

  it("escapes backslashes and pipes in Markdown cells and skips unreadable JSON", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skyblur-e2e-escape-"));
    tempDirs.push(dir);
    const summaryDir = path.join(dir, ".e2e-summary");
    fs.mkdirSync(summaryDir);
    const stepSummaryPath = path.join(dir, "step-summary.md");

    fs.writeFileSync(path.join(summaryDir, "broken.json"), "{invalid-json");
    fs.writeFileSync(
      path.join(summaryDir, "e2e-smoke.json"),
      JSON.stringify({
        stats: { expected: 1, unexpected: 0, flaky: 0, skipped: 0, duration: 500 },
        errors: [],
        suites: [
          {
            title: "e2e\\suite|name",
            file: "e2e/test.spec.ts",
            specs: [
              {
                title: "handles a\\b | c",
                file: "e2e/test.spec.ts",
                line: 10,
                tests: [
                  {
                    projectName: "chromium",
                    status: "expected",
                    results: [{ duration: 500 }],
                  },
                ],
              },
            ],
          },
        ],
      }),
    );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      writeGitHubE2ESummary({ summaryDir, stepSummaryPath });
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }

    const written = fs.readFileSync(stepSummaryPath, "utf8");
    expect(written).toContain("e2e\\\\suite\\|name");
    expect(written).toContain("handles a\\\\b \\| c");
  });
});
