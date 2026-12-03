const JAVA_ORIGIN =
  "https://codeverse-java-worker.vercel.app";

const JAVA_RUNTIME_URL =
  `${JAVA_ORIGIN}/runtime.html`;

const INITIALIZATION_TIMEOUT = 120000;
const EXECUTION_TIMEOUT = 20000;

const MAX_CODE_LENGTH = 10000;
const MAX_STEPS = 500;

// ==========================================
// RESULT VALIDATION
// ==========================================

function validateResult(result) {
  if (
    !result ||
    result.language !== "java" ||
    typeof result.success !== "boolean" ||
    !Array.isArray(result.steps) ||
    result.steps.length > MAX_STEPS ||
    typeof result.output !== "string" ||
    result.output.length > 10000 ||
    !(
      result.error === null ||
      (
        typeof result.error === "string" &&
        result.error.length <= 2000
      )
    )
  ) {
    return false;
  }

  return result.steps.every((step, index) => {
    if (
      !step ||
      step.stepNumber !== index + 1 ||
      !Number.isInteger(step.lineNumber) ||
      step.lineNumber < 1 ||
      typeof step.event !== "string" ||
      typeof step.explanation !== "string" ||
      typeof step.output !== "string" ||
      step.output.length > 10000 ||
      !step.variables ||
      typeof step.variables !== "object" ||
      Array.isArray(step.variables)
    ) {
      return false;
    }

    const variables =
      Object.entries(step.variables);

    return (
      variables.length <= 50 &&
      variables.every(
        ([name, value]) =>
          typeof name === "string" &&
          typeof value === "string" &&
          value.length <= 200
      )
    );
  });
}

// ==========================================
// JAVA EXECUTION SERVICE
// ==========================================

export async function executeJava(
  code,
  options = {}
) {
  if (
    typeof code !== "string" ||
    !code.trim()
  ) {
    throw new Error(
      "Java source code cannot be empty."
    );
  }

  if (code.length > MAX_CODE_LENGTH) {
    throw new Error(
      "Java code cannot exceed 10,000 characters."
    );
  }

  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();

    const iframe =
      document.createElement("iframe");

    iframe.setAttribute(
      "sandbox",
      "allow-scripts allow-same-origin"
    );

    iframe.setAttribute(
      "referrerpolicy",
      "no-referrer"
    );

    iframe.setAttribute(
      "aria-hidden",
      "true"
    );

    iframe.style.display = "none";
    iframe.src = JAVA_RUNTIME_URL;

    let settled = false;
    let started = false;
    let executing = false;
    let timer = null;

    // --------------------------------------
    // CLEANUP
    // --------------------------------------

    function cleanup() {
      clearTimeout(timer);

      window.removeEventListener(
        "message",
        handleMessage
      );

      iframe.remove();
    }

    function finish(error, result) {
      if (settled) return;

      settled = true;

      cleanup();

      if (error) {
        reject(error);
      } else {
        resolve(result);
      }
    }

    function setDeadline(duration, message) {
      clearTimeout(timer);

      timer = setTimeout(() => {
        finish(new Error(message));
      }, duration);
    }

    // --------------------------------------
    // STATUS HANDLER
    // --------------------------------------

    function reportStatus(message) {
      if (
        typeof options.onStatus === "function"
      ) {
        try {
          options.onStatus(message);
        } catch {
          // Ignore UI callback errors.
        }
      }
    }

    // --------------------------------------
    // SECURE MESSAGE HANDLER
    // --------------------------------------

    function handleMessage(event) {
      if (
        event.origin !== JAVA_ORIGIN ||
        event.source !== iframe.contentWindow
      ) {
        return;
      }

      const data = event.data;

      if (
        !data ||
        typeof data !== "object" ||
        data.source !== "codeverse-java-worker"
      ) {
        return;
      }

      // Runtime handshake

      if (data.type === "READY") {
        if (started) return;

        if (data.language !== "java") {
          finish(
            new Error(
              "Invalid Java runtime handshake."
            )
          );

          return;
        }

        if (
          data.publicExecutionEnabled !== true
        ) {
          finish(
            new Error(
              "Java execution is currently under development."
            )
          );

          return;
        }

        started = true;

        reportStatus(
          "Initializing Java execution engine..."
        );

        iframe.contentWindow.postMessage(
          {
            type: "EXECUTE",
            requestId,
            language: "java",
            code
          },
          JAVA_ORIGIN
        );

        return;
      }

      // Runtime-level errors

      if (data.type === "RUNTIME_ERROR") {
        finish(
          new Error(
            String(
              data.error ||
              "Java runtime failed to initialize."
            ).slice(0, 2000)
          )
        );

        return;
      }

      // Request validation

      if (
        !started ||
        data.requestId !== requestId
      ) {
        return;
      }

      switch (data.type) {
        case "STATUS": {
          const message = String(
            data.message ||
            "Preparing Java execution..."
          ).slice(0, 500);

          reportStatus(message);

          if (
            !executing &&
            (
              data.phase === "EXECUTING" ||
              message === "Executing Java code..."
            )
          ) {
            executing = true;

            setDeadline(
              EXECUTION_TIMEOUT,
              "Java execution timed out. Your program may contain an infinite loop or a long-running operation."
            );
          }

          break;
        }

        case "RESULT": {
          if (!validateResult(data.result)) {
            finish(
              new Error(
                "Java execution engine returned an invalid result."
              )
            );

            return;
          }

          finish(null, data.result);

          break;
        }

        case "ERROR": {
          finish(
            new Error(
              String(
                data.error ||
                "Java execution failed."
              ).slice(0, 2000)
            )
          );

          break;
        }

        default:
          break;
      }
    }

    // --------------------------------------
    // INITIALIZE SANDBOX
    // --------------------------------------

    window.addEventListener(
      "message",
      handleMessage
    );

    iframe.onerror = () => {
      finish(
        new Error(
          "Unable to load the Java execution engine. Please try again later."
        )
      );
    };

    setDeadline(
      INITIALIZATION_TIMEOUT,
      "Java runtime initialization or compilation timed out. Please try again."
    );

    reportStatus(
      "Connecting to Java execution engine..."
    );

    try {
      document.body.appendChild(iframe);
    } catch (error) {
      finish(error);
    }
  });
}