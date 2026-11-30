import { getPHPWorkerUrl } from "../../workers/phpWorkerFactory";

const APP_ORIGIN =
  "https://codeverse-olive-three.vercel.app";

const MAX_CODE_LENGTH = 10000;
const MAX_TRACE_RECORDS = 501;
const MAX_OUTPUT_LENGTH = 10000;
const MAX_ERROR_LENGTH = 20000;
const MAX_VARIABLES = 50;
const MAX_VARIABLE_LENGTH = 200;

const INITIALIZATION_TIMEOUT = 125000;
const EXECUTION_TIMEOUT = 20000;

export function getPHPExecutionWorkerUrl() {
  return getPHPWorkerUrl();
}

function validateResult(result) {
  if (
    !result ||
    result.language !== "php" ||
    typeof result.success !== "boolean" ||
    typeof result.output !== "string" ||
    result.output.length > MAX_OUTPUT_LENGTH ||
    !Array.isArray(result.steps) ||
    result.steps.length > MAX_TRACE_RECORDS
  ) {
    return false;
  }

  if (
    result.error !== null &&
    (
      typeof result.error !== "string" ||
      result.error.length > MAX_ERROR_LENGTH
    )
  ) {
    return false;
  }

  let completed = false;
  let executionSteps = 0;

  for (let index = 0; index < result.steps.length; index++) {
    const step = result.steps[index];

    if (
      !step ||
      completed ||
      step.stepNumber !== index + 1 ||
      !Number.isInteger(step.lineNumber) ||
      step.lineNumber < 1 ||
      !["line", "complete"].includes(step.event) ||
      typeof step.explanation !== "string" ||
      step.explanation.length > 500 ||
      typeof step.output !== "string" ||
      step.output.length > MAX_OUTPUT_LENGTH ||
      !step.variables ||
      typeof step.variables !== "object" ||
      Array.isArray(step.variables)
    ) {
      return false;
    }

    const variables = Object.entries(
      step.variables
    );

    if (
      variables.length > MAX_VARIABLES ||
      variables.some(
        ([, value]) =>
          typeof value !== "string" ||
          value.length > MAX_VARIABLE_LENGTH
      )
    ) {
      return false;
    }

    if (step.event === "line") {
      executionSteps++;

      if (executionSteps > 500) {
        return false;
      }
    }

    if (step.event === "complete") {
      completed = true;
    }
  }

  if (result.success && !completed) {
    return false;
  }

  if (!result.success && completed) {
    return false;
  }

  return true;
}

export async function executePHP(
  code,
  options = {}
) {
  if (
    typeof code !== "string" ||
    !code.trim()
  ) {
    throw new Error("PHP code cannot be empty.");
  }

  if (code.length > MAX_CODE_LENGTH) {
    throw new Error(
      "PHP code cannot exceed 10,000 characters."
    );
  }

  if (window.location.origin !== APP_ORIGIN) {
    throw new Error(
      "PHP execution is configured for the CODEVERSE production website."
    );
  }

  return new Promise((resolve, reject) => {
    let iframe = null;
    let timeout = null;

    let ready = false;
    let finished = false;
    let executing = false;

    function notifyStatus(message) {
      if (typeof options.onStatus === "function") {
        try {
          options.onStatus(message);
        } catch {
          // Status display must not interrupt execution.
        }
      }
    }

    function cleanup() {
      clearTimeout(timeout);

      window.removeEventListener(
        "message",
        handleMessage
      );

      if (iframe) {
        iframe.remove();
        iframe = null;
      }
    }

    function fail(message) {
      if (finished) return;

      finished = true;
      cleanup();

      reject(new Error(message));
    }

    function succeed(result) {
      if (finished) return;

      finished = true;
      cleanup();

      resolve(result);
    }

    function setTimeoutLimit(duration, message) {
      clearTimeout(timeout);

      timeout = setTimeout(
        () => fail(message),
        duration
      );
    }

    function handleMessage(event) {
      if (
        finished ||
        !iframe ||
        event.source !== iframe.contentWindow ||
        event.origin !== "null"
      ) {
        return;
      }

      const message = event.data;

      if (
        !message ||
        typeof message !== "object"
      ) {
        return;
      }

      if (message.type === "READY") {
        if (
          ready ||
          message.language !== "php"
        ) {
          return;
        }

        ready = true;

        notifyStatus("PHP sandbox initialized.");

        try {
          const workerUrl = new URL(
            getPHPExecutionWorkerUrl(),
            window.location.origin
          ).href;

          iframe.contentWindow.postMessage(
            {
              type: "EXECUTE",
              language: "php",
              code,
              workerUrl,
            },
            "*"
          );

        } catch (error) {
          fail(
            error?.message ||
            "Unable to start PHP execution."
          );
        }

        return;
      }

      if (!ready) return;

      if (message.type === "STATUS") {
        if (message.language !== "php") {
          return;
        }

        if (
          message.phase === "EXECUTING" &&
          !executing
        ) {
          executing = true;

          setTimeoutLimit(
            EXECUTION_TIMEOUT,
            "PHP execution timed out."
          );
        }

        notifyStatus(
          String(message.message || "").slice(0, 500)
        );

        return;
      }

      if (message.type === "RESULT") {
        if (!validateResult(message.data)) {
          fail("Invalid PHP execution response.");
          return;
        }

        succeed(message.data);

        return;
      }

      if (message.type === "ERROR") {
        fail(
          String(
            message.message ||
            "PHP execution engine is unavailable."
          ).slice(0, 2000)
        );
      }
    }

    try {
      window.addEventListener(
        "message",
        handleMessage
      );

      iframe = document.createElement("iframe");

      iframe.setAttribute(
        "sandbox",
        "allow-scripts"
      );

      iframe.setAttribute(
        "referrerpolicy",
        "no-referrer"
      );

      iframe.hidden = true;

      iframe.src =
        "/sandbox/php-runtime-sandbox.html";

      setTimeoutLimit(
        INITIALIZATION_TIMEOUT,
        "PHP runtime initialization timed out."
      );

      document.body.appendChild(iframe);

    } catch (error) {
      fail(
        error?.message ||
        "Unable to create PHP execution sandbox."
      );
    }
  });
}