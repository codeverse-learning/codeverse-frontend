import { getPHPLoaderModule } from "@php-wasm/web-8-4";
import { PHP, loadPHPRuntime } from "@php-wasm/universal";

const PHP_VERSION = "8.4";

const MAX_CODE_LENGTH = 10000;
const MAX_OUTPUT_LENGTH = 10000;
const MAX_ERROR_LENGTH = 20000;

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

function sendResult(success, output, error) {
  self.postMessage({
    type: "RESULT",
    data: {
      language: "php",
      success,
      steps: [],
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
    sendError("PHP code cannot exceed 10,000 characters.");
    return;
  }

  let php = null;
  let executionStarted = false;

  try {
    sendStatus(
      "INITIALIZING",
      `Initializing PHP ${PHP_VERSION} runtime...`
    );

    // Load only the PHP 8.4 runtime.
    const loaderModule = await getPHPLoaderModule();

    const runtimeId = await loadPHPRuntime(
      loaderModule
    );

    php = new PHP(runtimeId);

    const code = source.trimStart().startsWith("<?")
      ? source
      : `<?php\n${source}`;

    executionStarted = true;

    sendStatus(
      "EXECUTING",
      "Executing PHP code..."
    );

    const response = await php.run({
      code,
    });

    const output = response.text || "";
    const errors = response.errors || "";

    if (output.length > MAX_OUTPUT_LENGTH) {
      sendResult(
        false,
        output,
        "Maximum console output exceeded."
      );
      return;
    }

    if (response.exitCode !== 0) {
      sendResult(
        false,
        output,
        errors ||
          `PHP execution failed with exit code ${response.exitCode}.`
      );
      return;
    }

    sendResult(true, output, errors || null);

  } catch (error) {
    if (executionStarted) {
      sendResult(
        false,
        error?.response?.text || "",
        error?.response?.errors ||
          error?.message ||
          "PHP execution failed."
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
        php.exit();
      } catch {
        // Runtime cleanup failure.
      }
    }
  }
});