import { instrumentPHP } from "./phpInstrumenter.js";
import { createPHPTraceRuntime } from "./phpTraceRuntime.js";

export function createPHPTraceProgram(code) {
  const instrumented = instrumentPHP(code);

  const {
    traceName,
    instrumentedCode,
    statementCount,
    hasOpeningTag,
  } = instrumented;

  const runtime = createPHPTraceRuntime(traceName);

  let source = instrumentedCode;

  if (hasOpeningTag) {
    source = source.replace(/^\s*<\?php\b/i, "");
  }

  if (source.includes("?>")) {
    throw new Error(
      "PHP closing tags and mixed HTML are not yet supported in tracing mode."
    );
  }

  const finalLine = Math.max(
    1,
    code.trimEnd().split(/\r\n|\n|\r/).length
  );

  const completionTrace =
    `\\${traceName}(${finalLine}, get_defined_vars(), "complete");`;

  const program = `<?php
${runtime}

ob_start();

try {
${source}

${completionTrace}

} finally {
    if (ob_get_level() > 0) {
        ob_end_flush();
    }
}
`;

  return {
    language: "php",
    traceName,
    traceFile: "/tmp/" + traceName + ".jsonl",
    code: program,
    statementCount,
    finalLine,
  };
}