import {
  WASI,
  File,
  OpenFile,
  ConsoleStdout,
} from "@bjorn3/browser_wasi_shim";

import {
  CPP_TRACE_PREFIX,
  parseCppTraceRecords,
} from "./cppTraceRuntime";

const MAX_OUTPUT_LENGTH = 10000;
const MAX_TRACE_LENGTH = 8000000;
const MAX_ERROR_LENGTH = 2000;
const MAX_STEPS = 500;

export async function runCppModule(
  module,
  stdin = ""
) {
  if (!(module instanceof WebAssembly.Module)) {
    throw new Error(
      "Invalid WebAssembly module."
    );
  }

  let output = "";
  let errorOutput = "";
  let traceBuffer = "";
  let traceLength = 0;
  let limitExceeded = false;

  const steps = [];

  const encoder = new TextEncoder();
  const stdoutDecoder = new TextDecoder();
  const stderrDecoder = new TextDecoder();

  function appendOutput(text) {
    if (
      output.length + text.length >
      MAX_OUTPUT_LENGTH
    ) {
      throw new Error(
        "Maximum output limit exceeded."
      );
    }

    output += text;
  }

  function processErrorLine(rawLine) {
    const line = rawLine.replace(/\r$/, "");

    if (
      line === "__CODEVERSE_TRACE_LIMIT__"
    ) {
      limitExceeded = true;
      return;
    }

    if (!line.startsWith(CPP_TRACE_PREFIX)) {
      if (line.trim()) {
        errorOutput = (
          errorOutput + line + "\n"
        ).slice(0, MAX_ERROR_LENGTH);
      }

      return;
    }

    const payload = line.slice(
      CPP_TRACE_PREFIX.length
    );

    let record;

    try {
      record = JSON.parse(payload);
    } catch {
      throw new Error(
        `Malformed C/C++ trace at step ${
          steps.length + 1
        }. Record length: ${payload.length}.`
      );
    }

    if (
      record.stepNumber !== steps.length + 1 ||
      steps.length >= MAX_STEPS
    ) {
      throw new Error(
        "Invalid execution trace sequence."
      );
    }

    const parsed = parseCppTraceRecords(
      CPP_TRACE_PREFIX +
      JSON.stringify({
        ...record,
        stepNumber: 1,
      })
    );

    const step = parsed.steps[0];

    if (!step) {
      throw new Error(
        "Invalid execution trace record."
      );
    }

    steps.push({
      ...step,
      stepNumber: steps.length + 1,
      output,
    });
  }

  function appendTrace(text) {
    traceLength += text.length;

    if (traceLength > MAX_TRACE_LENGTH) {
      throw new Error(
        "Maximum trace data limit exceeded."
      );
    }

    traceBuffer += text;

    let newlineIndex;

    while (
      (newlineIndex =
        traceBuffer.indexOf("\n")) !== -1
    ) {
      const line = traceBuffer.slice(
        0,
        newlineIndex
      );

      traceBuffer = traceBuffer.slice(
        newlineIndex + 1
      );

      processErrorLine(line);
    }
  }

  const input = encoder.encode(
    String(stdin).slice(0, 10000)
  );

  const fds = [
    new OpenFile(new File(input)),

    new ConsoleStdout((data) => {
      appendOutput(
        stdoutDecoder.decode(data, {
          stream: true,
        })
      );
    }),

    new ConsoleStdout((data) => {
      appendTrace(
        stderrDecoder.decode(data, {
          stream: true,
        })
      );
    }),
  ];

  try {
    const wasi = new WASI([], [], fds);

    const instance =
      await WebAssembly.instantiate(module, {
        wasi_snapshot_preview1:
          wasi.wasiImport,
      });

    const exitCode = wasi.start(instance);

    appendOutput(stdoutDecoder.decode());
    appendTrace(stderrDecoder.decode());

    if (traceBuffer.trim()) {
      processErrorLine(traceBuffer);
      traceBuffer = "";
    }

    const success =
      exitCode === 0 && !limitExceeded;

    if (success && steps.length > 0) {
      const lastStep = steps[steps.length - 1];

      steps.push({
        stepNumber: steps.length + 1,
        lineNumber: lastStep.lineNumber,
        event: "complete",
        variables: {
          ...lastStep.variables,
        },
        output,
        explanation:
          "Program execution completed successfully.",
      });
    }

    return {
      success,
      steps,
      output,
      errorOutput,
      exitCode,

      error: limitExceeded
        ? "Maximum execution steps exceeded."
        : success
          ? null
          : errorOutput ||
            `Program exited with code ${exitCode}.`,
    };

  } catch (error) {
    return {
      success: false,
      steps,
      output,
      errorOutput,
      exitCode: null,

      error: limitExceeded
        ? "Maximum execution steps exceeded."
        : String(
            error?.message || error
          ).slice(0, MAX_ERROR_LENGTH),
    };
  }
}