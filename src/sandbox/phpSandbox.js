import {
  getPHPExecutionWorkerUrl,
} from "../services/execution/phpExecution";

const APP_ORIGIN =
  "https://codeverse-olive-three.vercel.app";

const TEST_TIMEOUT = 145000;

const runButton = document.getElementById("run-test");
const outputElement = document.getElementById("output");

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
      result.output.length > 10000
    ) {
      finish("Invalid PHP runtime response.");
      return;
    }

    log("\n--- PHP OUTPUT ---");
    log(result.output || "(No output)");

    if (result.error) {
      log(
        "\nRuntime message: " +
        String(result.error).slice(0, 2000)
      );
    }

    const verified =
      result.success &&
      /^CODEVERSE PHP Runtime: 8\.4\.\d+/.test(
        result.output.trim()
      );

    finish(
      verified
        ? "\nPHP runtime test PASSED."
        : "\nPHP runtime test FAILED."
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
    "Starting PHP runtime verification...";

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

  timeout = setTimeout(() => {
    finish("\nPHP runtime test timed out.");
  }, TEST_TIMEOUT);

  document.body.appendChild(iframe);
}

runButton.addEventListener("click", runTest);

window.addEventListener("pagehide", cleanup);