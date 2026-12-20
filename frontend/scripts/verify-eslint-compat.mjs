import assert from "node:assert/strict";
import { ESLint } from "eslint";

// Exercise the real Next config and its plugins, including the packages whose
// peer declarations are extended locally. No source file is written or fixed.
const eslint = new ESLint();
const [result] = await eslint.lintText(`
import { useState } from 'react';
const legacy = require('node:path');
export function Probe({ enabled }: { enabled: boolean }) {
  if (enabled) useState(0);
  return <div>{[1, 2].map(() => <img src="/probe.png" />)}</div>;
}
export default () => <Probe enabled={true} />;
`, { filePath: "src/__eslint_compat_probe__.tsx" });

assert.equal(result.fatalErrorCount, 0, "ESLint must parse TSX successfully");
const detected = new Set(result.messages.map((message) => message.ruleId));
for (const rule of [
  "react/jsx-key",
  "react-hooks/rules-of-hooks",
  "jsx-a11y/alt-text",
  "import/no-anonymous-default-export",
  "@next/next/no-img-element",
  "@typescript-eslint/no-require-imports",
]) {
  assert.ok(detected.has(rule), `Expected ${rule} to detect the probe violation`);
}
console.log("ESLint compatibility checks passed (Next, React, hooks, a11y, import, TypeScript).");
