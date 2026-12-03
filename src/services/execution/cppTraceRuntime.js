
export const CPP_TRACE_PREFIX =
  "__CODEVERSE_TRACE__:";

export function createCppTraceRuntime() {
  return `
#include <stdio.h>
#include <stdlib.h>
#include <math.h>

static unsigned int cvtrace_step = 0;
static int cvtrace_first = 1;

static void cvtrace_begin(int line) {
    fflush(stdout);

    cvtrace_step++;

    if (cvtrace_step > 500) {
        fprintf(
            stderr,
            "__CODEVERSE_TRACE_LIMIT__\\n"
        );

        fflush(stderr);
        exit(124);
    }

    cvtrace_first = 1;

    fprintf(
        stderr,
        "\\n${CPP_TRACE_PREFIX}"
        "{\\"stepNumber\\":%u,"
        "\\"lineNumber\\":%d,"
        "\\"variables\\":{",
        cvtrace_step,
        line
    );
}

static void cvtrace_value(
    const char *name,
    long double value
) {
    if (!cvtrace_first) {
        fprintf(stderr, ",");
    }

    cvtrace_first = 0;

    fprintf(
        stderr,
        "\\"%s\\":\\"",
        name
    );

    if (isnan(value)) {
        fprintf(stderr, "NaN");
    } else if (isinf(value)) {
        fprintf(
            stderr,
            value < 0
                ? "-Infinity"
                : "Infinity"
        );
    } else {
        fprintf(
            stderr,
            "%.18Lg",
            value
        );
    }

    fprintf(stderr, "\\"");
}

static void cvtrace_end(void) {
    fprintf(stderr, "}}\\n");
    fflush(stderr);
}
`;
}

export function createCppTraceProgram(
  instrumentedSource
) {
  if (
    typeof instrumentedSource !== "string" ||
    !instrumentedSource.trim()
  ) {
    throw new Error(
      "Instrumented source cannot be empty."
    );
  }

  return [
    createCppTraceRuntime(),
    '#line 1 "main"',
    instrumentedSource,
  ].join("\n");
}

export function parseCppTraceRecords(
  stderr
) {
  const steps = [];
  const diagnostics = [];

  let limitExceeded = false;

  const lines = String(stderr || "")
    .split(/\r?\n/);

  for (const line of lines) {
    if (
      line === "__CODEVERSE_TRACE_LIMIT__"
    ) {
      limitExceeded = true;
      continue;
    }

    if (
      !line.startsWith(CPP_TRACE_PREFIX)
    ) {
      if (line.trim()) {
        diagnostics.push(line);
      }

      continue;
    }

    const payload = line.slice(
      CPP_TRACE_PREFIX.length
    );

    let record;

    try {
      record = JSON.parse(payload);
    } catch {
      throw new Error(
        "Invalid C/C++ trace record."
      );
    }

    if (
      !record ||
      record.stepNumber !== steps.length + 1 ||
      !Number.isInteger(record.lineNumber) ||
      record.lineNumber < 1 ||
      !record.variables ||
      typeof record.variables !== "object" ||
      Array.isArray(record.variables)
    ) {
      throw new Error(
        "Invalid C/C++ trace structure."
      );
    }

    const entries = Object.entries(
      record.variables
    );

    if (
      entries.length > 50 ||
      entries.some(
        ([name, value]) =>
          !/^[a-zA-Z_]\w*$/.test(name) ||
          typeof value !== "string" ||
          value.length > 200
      )
    ) {
      throw new Error(
        "Invalid traced variable data."
      );
    }

    if (steps.length >= 500) {
      throw new Error(
        "Maximum trace record count exceeded."
      );
    }

    steps.push({
      stepNumber: record.stepNumber,
      lineNumber: record.lineNumber,
      event: "line",
      variables: Object.fromEntries(entries),
      output: "",
      explanation:
        `Execution snapshot at line ${record.lineNumber}.`,
    });
  }

  return {
    steps,
    limitExceeded,
    diagnostics: diagnostics
      .join("\n")
      .slice(0, 2000),
  };
}
