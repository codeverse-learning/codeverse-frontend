
import {
  compileCppProgram,
} from "../services/execution/cppCompiler";

import {
  runCppModule,
} from "../services/execution/cppRuntime";

import {
  instrumentCppSource,
} from "../services/execution/cppInstrumenter";

import {
  createCppTraceProgram,
} from "../services/execution/cppTraceRuntime";

const MAX_CODE_LENGTH = 10000;

let started = false;

function sendStatus(message, phase) {
  self.postMessage({
    type: "STATUS",
    message,
    phase,
  });
}

function sendResult(language, result) {
  self.postMessage({
    type: "RESULT",
    language,

    result: {
      language,
      success: result.success,
      steps: result.steps || [],
      output: result.output || "",
      error: result.error ?? null,
    },
  });
}

self.addEventListener(
  "message",
  async (event) => {
    const data = event.data;

    if (
      !data ||
      data.type !== "EXECUTE" ||
      started
    ) {
      return;
    }

    started = true;

    const { language, code } = data;

    try {
      if (!["c", "cpp"].includes(language)) {
        throw new Error(
          "Unsupported language."
        );
      }

      if (
        typeof code !== "string" ||
        !code.trim()
      ) {
        throw new Error(
          "Source code cannot be empty."
        );
      }

      if (code.length > MAX_CODE_LENGTH) {
        throw new Error(
          "Source code cannot exceed 10,000 characters."
        );
      }

      const label =
        language === "c" ? "C" : "C++";

      sendStatus(
        `Preparing ${label} tracing engine...`,
        "INITIALIZING"
      );

      let instrumented;

      try {
        instrumented =
          await instrumentCppSource(
            language,
            code
          );

      } catch (error) {
        sendResult(language, {
          success: false,
          steps: [],
          output: "",
          error: String(
            error?.message || error
          ).slice(0, 2000),
        });

        return;
      }

      const traceProgram =
        createCppTraceProgram(
          instrumented.source
        );

      sendStatus(
        `Compiling ${label} code...`,
        "COMPILING"
      );

      const compiled =
        await compileCppProgram(
          language,
          traceProgram
        );

      if (!compiled.success) {
        sendResult(language, {
          success: false,
          steps: [],
          output: "",
          error: compiled.error,
        });

        return;
      }

      sendStatus(
        `Executing ${label} code...`,
        "EXECUTING"
      );

      const execution =
        await runCppModule(
          compiled.module
        );

      sendResult(
        language,
        execution
      );

    } catch (error) {
      self.postMessage({
        type: "ERROR",
        language,

        error: String(
          error?.message || error
        ).slice(0, 2000),
      });
    }
  }
);

self.postMessage({
  type: "READY",
  languages: ["c", "cpp"],
});
