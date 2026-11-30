import { getPHPExecutionWorkerUrl } from "../services/execution/phpExecution";

const APP_ORIGIN =
  "https://codeverse-olive-three.vercel.app";

const TEST_TIMEOUT = 145000;

const runButton =
  document.getElementById("run-test");

const outputElement =
  document.getElementById("output");

let iframe = null;
let timeout = null;
let running = false;
let ready = false;

function log(message) {
  outputElement.textContent += `\n${message}`;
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

  running = false;
  ready = false;
  runButton.disabled = false;
}

function finish(message) {
  log(message);
  cleanup();
}

function handleMessage(event) {
  if (
    !running ||
    !iframe ||
    event.source !== iframe.contentWindow ||
    event.origin !== "null"
  ) {
    return;
  }

  const message = event.data;

  if (!message || typeof message !== "object") {
    return;
  }

  if (message.type === "READY") {
    if (ready || message.language !== "php") {
      return;
    }

    ready = true;

    log("Sandbox initialized.");

    const workerUrl = new URL(
      getPHPExecutionWorkerUrl(),
      window.location.origin
    ).href;

    iframe.contentWindow.postMessage(
      {
        type: "PHP_RUNTIME_TEST",
        workerUrl,
      },
      "*"
    );

    return;
  }

  if (message.type === "STATUS") {
    log(
      String(message.message || "").slice(0, 500)
    );

    return;
  }

  if (message.type === "RESULT") {
    const result = message.data;

    if (
      !result ||
      result.language !== "php" ||
      typeof result.success !== "boolean" ||
      typeof result.output !== "string" ||
      result.output.length > 10000 ||
      !Array.isArray(result.steps) ||
      result.steps.length > 500
    ) {
      finish("Invalid PHP trace response.");
      return;
    }

    log("\n--- PHP OUTPUT ---");

    log(result.output || "(No output)");

    log("\n--- EXECUTION TRACE ---");

    log(JSON.stringify(result.steps, null, 2));

    log(`\nTotal steps: ${result.steps.length}`);

    if (result.error) {
      log(
        "\nRuntime message: " +
        String(result.error).slice(0, 2000)
      );
    }

    const expected = [
      { line: 2, variables: {} },
      { line: 3, variables: { x: "10" } },
      {
        line: 4,
        variables: { x: "10", y: "20" },
      },
      {
        line: 5,
        variables: {
          x: "10",
          y: "20",
          sum: "30",
        },
      },
    ];

    const traceVerified =
      result.steps.length === expected.length &&
      expected.every((item, index) => {
        const step = result.steps[index];

        return (
          step &&
          step.stepNumber === index + 1 &&
          step.lineNumber === item.line &&
          step.variables &&
          typeof step.variables === "object" &&
          Object.entries(item.variables).every(
            ([name, value]) =>
              step.variables[name] === value
          )
        );
      });

    const verified =
      result.success &&
      !result.error &&
      result.output.trim() === "30" &&
      traceVerified;

    finish(
      verified
        ? "\nPHP tracing test PASSED."
        : "\nPHP tracing test FAILED."
    );

    return;
  }

  if (message.type === "ERROR") {
    finish(
      "\nERROR: " +
      String(
        message.message || "Unknown runtime error."
      ).slice(0, 2000)
    );
  }
}

function runTest() {
  if (running) return;

  if (window.location.origin !== APP_ORIGIN) {
    outputElement.textContent =
      "This test is configured for the CODEVERSE production website.";

    return;
  }

  running = true;
  ready = false;

  runButton.disabled = true;

  outputElement.textContent =
    "Starting PHP tracing verification...";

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

  timeout = setTimeout(
    () => finish("\nPHP tracing test timed out."),
    TEST_TIMEOUT
  );

  document.body.appendChild(iframe);
}

runButton.addEventListener("click", runTest);

window.addEventListener("pagehide", cleanup);