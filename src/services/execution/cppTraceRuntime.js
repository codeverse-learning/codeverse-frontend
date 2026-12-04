export const CPP_TRACE_PREFIX =
  "__CODEVERSE_TRACE__:";

export function createCppTraceRuntime() {
  return `
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

static unsigned int cvtrace_step = 0;
static int cvtrace_first = 1;

static char cvtrace_buffer[32768];
static size_t cvtrace_length = 0;

static void cvtrace_append(const char *text) {
    size_t length = strlen(text);

    if (
        cvtrace_length + length >=
        sizeof(cvtrace_buffer)
    ) {
        fprintf(
            stderr,
            "__CODEVERSE_TRACE_LIMIT__\\n"
        );

        fflush(stderr);
        exit(124);
    }

    memcpy(
        cvtrace_buffer + cvtrace_length,
        text,
        length
    );

    cvtrace_length += length;

    cvtrace_buffer[cvtrace_length] = '\\0';
}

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
    cvtrace_length = 0;
    cvtrace_buffer[0] = '\\0';

    char header[256];

    snprintf(
        header,
        sizeof(header),
        "${CPP_TRACE_PREFIX}"
        "{\\"stepNumber\\":%u,"
        "\\"lineNumber\\":%d,"
        "\\"variables\\":{",
        cvtrace_step,
        line
    );

    cvtrace_append(header);
}

static void cvtrace_value(
    const char *name,
    long double value
) {
    if (!cvtrace_first) {
        cvtrace_append(",");
    }

    cvtrace_first = 0;

    char number[128];

    double numeric_value = (double)value;

    if (isnan(numeric_value)) {
        snprintf(
            number,
            sizeof(number),
            "NaN"
        );
    } else if (isinf(numeric_value)) {
        snprintf(
            number,
            sizeof(number),
            "%s",
            numeric_value < 0
                ? "-Infinity"
                : "Infinity"
        );
    } else {
        snprintf(
            number,
            sizeof(number),
            "%.17g",
            numeric_value
        );
    }

    cvtrace_append("\\"");
    cvtrace_append(name);
    cvtrace_append("\\":\\"");
    cvtrace_append(number);
    cvtrace_append("\\"");
}

static void cvtrace_end(void) {
    cvtrace_append("}}\\n");

    fwrite(
        cvtrace_buffer,
        1,
        cvtrace_length,
        stderr
    );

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

export function parseCppTraceRecords(stderr) {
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

    if (!line.startsWith(CPP_TRACE_PREFIX)) {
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
        "Malformed C/C++ execution trace."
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