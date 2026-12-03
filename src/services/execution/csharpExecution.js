
const APP_ORIGIN =
  "https://codeverse-olive-three.vercel.app";

const SANDBOX_URL =
  `${APP_ORIGIN}/sandbox/csharp-runtime-sandbox.html`;

const INITIALIZATION_TIMEOUT = 185000;
const EXECUTION_TIMEOUT = 65000;

const MAX_CODE_LENGTH = 10000;
const MAX_OUTPUT_LENGTH = 10000;
const MAX_STEPS = 500;

function validateResult(result) {
  if (
    !result ||
    result.language !== "csharp" ||
    typeof result.success !== "boolean" ||
    typeof result.output !== "string" ||
    result.output.length > MAX_OUTPUT_LENGTH ||
    !Array.isArray(result.steps) ||
    result.steps.length > MAX_STEPS ||
    !(
      result.error === null ||
      (
        typeof result.error === "string" &&
        result.error.length <= 2000
      )
    )
  ) {
    throw new Error("Invalid C# execution result.");
  }

  for (let i = 0; i < result.steps.length; i++) {
    const step = result.steps[i];

    if (
      !step ||
      step.stepNumber !== i + 1 ||
      !Number.isInteger(step.lineNumber) ||
      step.lineNumber < 1 ||
      step.event !== "line" ||
      typeof step.output !== "string" ||
      step.output.length > MAX_OUTPUT_LENGTH ||
      typeof step.explanation !== "string" ||
      step.explanation.length > 500 ||
      !step.variables ||
      typeof step.variables !== "object" ||
      Array.isArray(step.variables)
    ) {
      throw new Error("Invalid C# trace snapshot.");
    }

    const variables = Object.entries(
      step.variables
    );

    if (
      variables.length > 50 ||
      variables.some(
        ([name, value]) =>
          !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) ||
          typeof value !== "string" ||
          value.length > 200
      )
    ) {
      throw new Error("Invalid C# variable snapshot.");
    }
  }

  return result;
}

export function executeCSharp(code) {
  if (
    typeof code !== "string" ||
    !code.trim()
  ) {
    return Promise.reject(
      new Error("Code cannot be empty.")
    );
  }

  if (code.length > MAX_CODE_LENGTH) {
    return Promise.reject(
      new Error(
        "C# code cannot exceed 10,000 characters."
      )
    );
  }

  if (window.location.origin !== APP_ORIGIN) {
    return Promise.reject(
      new Error(
        "C# execution is available on the deployed CODEVERSE platform."
      )
    );
  }

  return new Promise((resolve, reject) => {
    const iframe = document.createElement("iframe");

    iframe.setAttribute(
      "sandbox",
      "allow-scripts"
    );

    iframe.setAttribute(
      "aria-hidden",
      "true"
    );

    iframe.referrerPolicy = "no-referrer";
    iframe.style.display = "none";

    let timer = null;
    let finished = false;
    let started = false;

    function cleanup() {
      clearTimeout(timer);

      window.removeEventListener(
        "message",
        handleMessage
      );

      iframe.remove();
    }

    function fail(message) {
      if (finished) return;

      finished = true;
      cleanup();

      reject(
        new Error(
          String(message).slice(0, 2000)
        )
      );
    }

    function succeed(result) {
      if (finished) return;

      finished = true;
      cleanup();
      resolve(result);
    }

    function setTimeoutLimit(duration, message) {
      clearTimeout(timer);

      timer = setTimeout(() => {
        fail(message);
      }, duration);
    }

    function handleMessage(event) {
      if (
        finished ||
        event.source !== iframe.contentWindow ||
        event.origin !== "null"
      ) {
        return;
      }

      const data = event.data;

      if (!data || typeof data !== "object") {
        return;
      }

      if (data.type === "READY") {
        if (started) return;

        if (
          !Array.isArray(data.languages) ||
          !data.languages.includes("csharp")
        ) {
          fail("Invalid C# sandbox configuration.");
          return;
        }

        started = true;

        iframe.contentWindow.postMessage(
          {
            type: "EXECUTE",
            language: "csharp",
            code,
          },
          "*"
        );

        return;
      }

      if (
        !started ||
        data.language !== "csharp"
      ) {
        return;
      }

      if (data.type === "STATUS") {
        if (data.phase === "EXECUTING") {
          setTimeoutLimit(
            EXECUTION_TIMEOUT,
            "C# compilation or execution timed out."
          );
        }

        return;
      }

      if (data.type === "RESULT") {
        try {
          succeed(
            validateResult(data.data)
          );
        } catch (error) {
          fail(error.message);
        }

        return;
      }

      if (data.type === "ERROR") {
        fail(
          data.error ||
          "C# runtime execution failed."
        );
      }
    }

    window.addEventListener(
      "message",
      handleMessage
    );

    iframe.onerror = () => {
      fail("Unable to load C# execution sandbox.");
    };

    setTimeoutLimit(
      INITIALIZATION_TIMEOUT,
      "C# runtime initialization timed out."
    );

    iframe.src = SANDBOX_URL;

    document.body.appendChild(iframe);
  });
}
