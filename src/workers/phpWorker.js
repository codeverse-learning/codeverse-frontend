import { getPHPLoaderModule } from "@php-wasm/web-8-4";
import { PHP, loadPHPRuntime } from "@php-wasm/universal";

import { createPHPTraceProgram } from "../services/execution/phpTraceProgram.js";

const PHP_VERSION = "8.4";

const MAX_CODE_LENGTH = 10000;
const MAX_OUTPUT_LENGTH = 10000;
const MAX_ERROR_LENGTH = 20000;

const MAX_STEPS = 500;
const MAX_TRACE_RECORDS = MAX_STEPS + 1;

const MAX_VARIABLES = 50;
const MAX_VARIABLE_LENGTH = 200;
const MAX_TRACE_FILE_LENGTH = 20000000;

let started = false;

function sendStatus(phase, message) {
  self.postMessage({
    type: "STATUS",
    phase,
    message,
  });
}

function sendError(message) {
  self.postMessage({
    type: "ERROR",
    message: String(message).slice(
      0,
      MAX_ERROR_LENGTH
    ),
  });
}

function sendResult(success, output, error, steps = []) {
  self.postMessage({
    type: "RESULT",
    data: {
      language: "php",
      success,
      steps,
      output: String(output || "").slice(
        0,
        MAX_OUTPUT_LENGTH
      ),
      error: error
        ? String(error).slice(0, MAX_ERROR_LENGTH)
        : null,
    },
  });
}

function readTraceSteps(php, traceFile) {
  if (!traceFile || !php.fileExists(traceFile)) {
    return [];
  }

  const content = php.readFileAsText(traceFile);

  if (content.length > MAX_TRACE_FILE_LENGTH) {
    throw new Error(
      "PHP trace data exceeded the maximum size."
    );
  }

  const lines = content
    .split(/\r?\n/)
    .filter((line) => line.trim());

  if (lines.length > MAX_TRACE_RECORDS) {
    throw new Error(
      "Maximum execution steps exceeded."
    );
  }

  const steps = [];

  let completed = false;
  let executionSteps = 0;

  for (const line of lines) {
    let record;

    try {
      record = JSON.parse(line);
    } catch {
      throw new Error("Invalid PHP trace record.");
    }

    if (
      !record ||
      record.stepNumber !== steps.length + 1 ||
      !Number.isInteger(record.lineNumber) ||
      record.lineNumber < 1 ||
      !["line", "complete"].includes(record.event) ||
      !record.variables ||
      typeof record.variables !== "object" ||
      Array.isArray(record.variables) ||
      typeof record.output !== "string"
    ) {
      throw new Error("Invalid PHP trace data.");
    }

    if (completed) {
      throw new Error(
        "Unexpected trace record after completion."
      );
    }

    if (record.event === "line") {
      executionSteps++;

      if (executionSteps > MAX_STEPS) {
        throw new Error(
          "Maximum execution steps exceeded."
        );
      }
    }

    if (record.event === "complete") {
      completed = true;
    }

    const variables = Object.create(null);

    for (const [name, value] of Object.entries(
      record.variables
    ).slice(0, MAX_VARIABLES)) {
      if (typeof value !== "string") {
        throw new Error(
          "Invalid PHP variable snapshot."
        );
      }

      variables[name] = value.slice(
        0,
        MAX_VARIABLE_LENGTH
      );
    }

    steps.push({
      stepNumber: steps.length + 1,
      lineNumber: record.lineNumber,
      event: record.event,
      variables,
      output: record.output.slice(
        0,
        MAX_OUTPUT_LENGTH
      ),
      explanation:
        record.event === "complete"
          ? "Program execution completed."
          : `Executing line ${record.lineNumber}`,
    });
  }

  return steps;
}

self.addEventListener("message", async (event) => {
  const message = event.data;

  if (
    started ||
    !message ||
    message.type !== "EXECUTE" ||
    message.language !== "php"
  ) {
    return;
  }

  started = true;

  const source = message.code;

  if (typeof source !== "string" || !source.trim()) {
    sendError("PHP code cannot be empty.");
    return;
  }

  if (source.length > MAX_CODE_LENGTH) {
    sendError(
      "PHP code cannot exceed 10,000 characters."
    );
    return;
  }

  let php = null;
  let traceProgram = null;
  let executionStarted = false;
  let steps = [];

  try {
    sendStatus(
      "INITIALIZING",
      "Preparing PHP trace program..."
    );

    try {
      traceProgram = createPHPTraceProgram(source);
    } catch (error) {
      sendResult(
        false,
        "",
        error?.message ||
          "Unable to prepare PHP code."
      );

      return;
    }

    sendStatus(
      "INITIALIZING",
      `Initializing PHP ${PHP_VERSION} runtime...`
    );

    const loaderModule = await getPHPLoaderModule();

    const runtimeId = await loadPHPRuntime(
      loaderModule
    );

    php = new PHP(runtimeId);

    executionStarted = true;

    sendStatus(
      "EXECUTING",
      "Executing PHP code..."
    );

    const response = await php.run({
      code: traceProgram.code,
    });

    const output = response.text || "";
    const errors = response.errors || "";

    steps = readTraceSteps(
      php,
      traceProgram.traceFile
    );

    if (output.length > MAX_OUTPUT_LENGTH) {
      sendResult(
        false,
        output,
        "Maximum console output exceeded.",
        steps.filter(
          (step) => step.event !== "complete"
        )
      );

      return;
    }

    if (response.exitCode !== 0) {
      sendResult(
        false,
        output,
        errors ||
          `PHP execution failed with exit code ${response.exitCode}.`,
        steps.filter(
          (step) => step.event !== "complete"
        )
      );

      return;
    }

    if (steps.length === 0) {
      sendResult(
        false,
        output,
        "PHP executed, but no trace records were captured.",
        steps
      );

      return;
    }

    const finalStep = steps[steps.length - 1];

    if (finalStep.event !== "complete") {
      sendResult(
        false,
        output,
        "PHP execution ended before the final execution snapshot.",
        steps
      );

      return;
    }

    sendResult(
      true,
      output,
      errors || null,
      steps
    );

  } catch (error) {
    if (executionStarted) {
      if (php && traceProgram) {
        try {
          steps = readTraceSteps(
            php,
            traceProgram.traceFile
          );
        } catch {
          // Trace data may be unavailable.
        }
      }

      sendResult(
        false,
        error?.response?.text || "",
        error?.response?.errors ||
          error?.message ||
          "PHP execution failed.",
        steps.filter(
          (step) => step.event !== "complete"
        )
      );

    } else {
      sendError(
        "PHP runtime initialization failed: " +
        (error?.message || "Unknown runtime error.")
      );
    }

  } finally {
    if (php) {
      try {
        if (
          traceProgram?.traceFile &&
          php.fileExists(traceProgram.traceFile)
        ) {
          php.unlink(traceProgram.traceFile);
        }
      } catch {
        // Trace file cleanup failure.
      }

      try {
        php.exit();
      } catch {
        // Runtime cleanup failure.
      }
    }
  }
});