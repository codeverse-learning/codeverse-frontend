
import { getCppWorkerUrl } from "../../workers/cppWorkerFactory";

const APP_ORIGIN =
  "https://codeverse-olive-three.vercel.app";

const LANGUAGES = ["c", "cpp"];

const MAX_CODE_LENGTH = 10000;
const MAX_OUTPUT_LENGTH = 10000;
const MAX_ERROR_LENGTH = 20000;
const MAX_STEPS = 501;
const MAX_VARIABLES = 50;
const MAX_VARIABLE_LENGTH = 200;

const INITIALIZATION_TIMEOUT = 185000;
const EXECUTION_TIMEOUT = 20000;

export function getCppRuntimeConfig() {
  return {
    workerUrl: getCppWorkerUrl(),
    languages: LANGUAGES,
    initializationTimeout: INITIALIZATION_TIMEOUT,
    executionTimeout: EXECUTION_TIMEOUT,
    maxCodeLength: MAX_CODE_LENGTH,
    maxOutputLength: MAX_OUTPUT_LENGTH,
    maxSteps: MAX_STEPS,
  };
}

function validateResult(result, language) {
  if (
    !result ||
    result.language !== language ||
    typeof result.success !== "boolean" ||
    typeof result.output !== "string" ||
    result.output.length > MAX_OUTPUT_LENGTH ||
    !Array.isArray(result.steps) ||
    result.steps.length > MAX_STEPS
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

  for (
    let index = 0;
    index < result.steps.length;
    index++
  ) {
    const step = result.steps[index];

    if (
      !step ||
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
  }

  return true;
}

export async function executeCpp(
  language,
  code,
  options = {}
) {
  if (!LANGUAGES.includes(language)) {
    throw new Error(
      "Unsupported programming language."
    );
  }

  const label =
    language === "c" ? "C" : "C++";

  if (
    typeof code !== "string" ||
    !code.trim()
  ) {
    throw new Error(
      `${label} code cannot be empty.`
    );
  }

  if (code.length > MAX_CODE_LENGTH) {
    throw new Error(
      `${label} code cannot exceed 10,000 characters.`
    );
  }

  if (window.location.origin !== APP_ORIGIN) {
    throw new Error(
      "C/C++ execution is configured for the CODEVERSE production website."
    );
  }

  return new Promise((resolve, reject) => {
    let iframe = null;
    let timer = null;

    let ready = false;
    let finished = false;
    let executing = false;

    function notifyStatus(message) {
      if (
        typeof options.onStatus === "function"
      ) {
        try {
          options.onStatus(message);
        } catch {
          // Status display must not interrupt execution.
        }
      }
    }

    function cleanup() {
      clearTimeout(timer);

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

    function setLimit(duration, message) {
      clearTimeout(timer);

      timer = setTimeout(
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
          !Array.isArray(message.languages) ||
          !message.languages.includes(language)
        ) {
          return;
        }

        ready = true;

        notifyStatus(
          `${label} sandbox initialized.`
        );

        try {
          const workerUrl = new URL(
            getCppWorkerUrl(),
            APP_ORIGIN
          ).href;

          iframe.contentWindow.postMessage(
            {
              type: "EXECUTE",
              language,
              code,
              workerUrl,
            },
            "*"
          );

        } catch (error) {
          fail(
            error?.message ||
            `Unable to initialize ${label} execution.`
          );
        }

        return;
      }

      if (!ready) return;

      if (message.language !== language) {
        return;
      }

      if (message.type === "STATUS") {
        if (
          message.phase === "EXECUTING" &&
          !executing
        ) {
          executing = true;

          setLimit(
            EXECUTION_TIMEOUT,
            `${label} execution timed out.`
          );
        }

        notifyStatus(
          String(
            message.message || ""
          ).slice(0, 500)
        );

        return;
      }

      if (message.type === "RESULT") {
        if (
          !validateResult(
            message.data,
            language
          )
        ) {
          fail(
            `Invalid ${label} execution response.`
          );

          return;
        }

        succeed(message.data);

        return;
      }

      if (message.type === "ERROR") {
        fail(
          String(
            message.message ||
            `${label} execution engine is unavailable.`
          ).slice(0, 2000)
        );
      }
    }

    try {
      window.addEventListener(
        "message",
        handleMessage
      );

      iframe =
        document.createElement("iframe");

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
        "/sandbox/cpp-runtime-sandbox.html";

      setLimit(
        INITIALIZATION_TIMEOUT,
        `${label} compiler initialization or compilation timed out.`
      );

      document.body.appendChild(iframe);

    } catch (error) {
      fail(
        error?.message ||
        `Unable to create ${label} execution sandbox.`
      );
    }
  });
}
