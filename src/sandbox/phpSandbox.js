import { getPHPExecutionWorkerUrl } from "../services/execution/phpExecution";

const APP_ORIGIN =
  "https://codeverse-olive-three.vercel.app";

const TEST_TIMEOUT = 145000;
const MAX_TRACE_RECORDS = 501;

const EXPECTED_OUTPUT =
  "IF|123|8|10|26|30|12";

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

function verifyTrace(result) {
  const steps = result.steps;

  const finalStep = steps.at(-1);

  const executionSteps = steps.filter(
    (step) => step?.event === "line"
  );

  const completionSteps = steps.filter(
    (step) => step?.event === "complete"
  );

  function hasSnapshot(expected) {
    return executionSteps.some((step) =>
      Object.entries(expected).every(
        ([name, value]) =>
          step.variables?.[name] === value
      )
    );
  }

  function hasOrderedSnapshots(snapshots) {
    let index = 0;

    for (const step of executionSteps) {
      const expected = snapshots[index];

      if (!expected) break;

      const matches = Object.entries(expected).every(
        ([name, value]) =>
          step.variables?.[name] === value
      );

      if (matches) {
        index++;
      }
    }

    return index === snapshots.length;
  }

  const validTrace =
    steps.length > 0 &&
    steps.length <= MAX_TRACE_RECORDS &&
    executionSteps.length <= 500 &&
    steps.every(
      (step, index) =>
        step &&
        step.stepNumber === index + 1 &&
        Number.isInteger(step.lineNumber) &&
        step.lineNumber > 0 &&
        ["line", "complete"].includes(step.event) &&
        typeof step.output === "string" &&
        step.variables &&
        typeof step.variables === "object" &&
        !Array.isArray(step.variables) &&
        Object.values(step.variables).every(
          (value) => typeof value === "string"
        )
    );

  if (!validTrace) {
    return [
      {
        name: "Trace structure",
        passed: false,
      },
    ];
  }

  const expectedFinalVariables = {
    x: "10",
    i: "4",
    value: "6",
    j: "3",
  };

  return [
    {
      name: "PHP execution",
      passed: result.success && !result.error,
    },
    {
      name: "Expected console output",
      passed: result.output === EXPECTED_OUTPUT,
    },
    {
      name: "Trace structure and step order",
      passed: validTrace,
    },
    {
      name: "If condition output",
      passed: result.output.startsWith("IF|"),
    },
    {
      name: "For loop iterations",
      passed: hasOrderedSnapshots([
        { i: "1" },
        { i: "2" },
        { i: "3" },
      ]),
    },
    {
      name: "While loop variable tracking",
      passed: hasOrderedSnapshots([
        { x: "10" },
        { x: "9" },
        { x: "8" },
      ]),
    },
    {
      name: "Do-while variable tracking",
      passed: hasOrderedSnapshots([
        { x: "8" },
        { x: "9" },
        { x: "10" },
      ]),
    },
    {
      name: "Foreach iterations",
      passed: hasOrderedSnapshots([
        { value: "2" },
        { value: "4" },
        { value: "6" },
      ]),
    },
    {
      name: "Continue statement output",
      passed:
        result.output.split("|")[4] === "26",
    },
    {
      name: "Function parameters",
      passed: hasSnapshot({
        a: "10",
        b: "20",
      }),
    },
    {
      name: "Function local variables",
      passed: hasSnapshot({
        a: "10",
        b: "20",
        sum: "30",
      }),
    },
    {
      name: "Return statement output",
      passed:
        result.output.split("|")[5] === "30",
    },
    {
      name: "Break statement output",
      passed:
        result.output.split("|")[6] === "12" &&
        hasSnapshot({ j: "3" }) &&
        !hasSnapshot({ j: "4" }) &&
        !hasSnapshot({ j: "5" }),
    },
    {
      name: "Single final completion event",
      passed:
        completionSteps.length === 1 &&
        finalStep?.event === "complete",
    },
    {
      name: "Final variable snapshot",
      passed:
        finalStep?.event === "complete" &&
        Object.entries(expectedFinalVariables).every(
          ([name, value]) =>
            finalStep.variables?.[name] === value
        ),
    },
    {
      name: "Final console output snapshot",
      passed:
        finalStep?.event === "complete" &&
        finalStep.output === EXPECTED_OUTPUT,
    },
    {
      name: "Function scope isolation",
      passed:
        finalStep?.event === "complete" &&
        !Object.hasOwn(finalStep.variables, "a") &&
        !Object.hasOwn(finalStep.variables, "b") &&
        !Object.hasOwn(finalStep.variables, "sum"),
    },
    {
      name: "Expected execution record count",
      passed:
        executionSteps.length === 49 &&
        completionSteps.length === 1 &&
        steps.length === 50,
    },
  ];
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
      result.steps.length > MAX_TRACE_RECORDS
    ) {
      finish("Invalid PHP trace response.");
      return;
    }

    log("\n--- PHP OUTPUT ---");
    log(result.output || "(No output)");

    log("\n--- EXPECTED OUTPUT ---");
    log(EXPECTED_OUTPUT);

    log("\n--- EXECUTION SUMMARY ---");

    log(`Total records: ${result.steps.length}`);

    log(
      `Execution steps: ${
        result.steps.filter(
          (step) => step?.event === "line"
        ).length
      }`
    );

    log(
      `Completion events: ${
        result.steps.filter(
          (step) => step?.event === "complete"
        ).length
      }`
    );

    log("\n--- FINAL EXECUTION SNAPSHOT ---");

    log(
      JSON.stringify(
        result.steps.at(-1) || null,
        null,
        2
      )
    );

    if (result.error) {
      log(
        "\nRuntime message: " +
        String(result.error).slice(0, 2000)
      );
    }

    const checks = verifyTrace(result);

    log("\n--- TEST RESULTS ---");

    for (const check of checks) {
      log(
        `${check.passed ? "PASS" : "FAIL"} - ${check.name}`
      );
    }

    const passedCount = checks.filter(
      (check) => check.passed
    ).length;

    log(
      `\nTests passed: ${passedCount}/${checks.length}`
    );

    const verified = checks.every(
      (check) => check.passed
    );

    finish(
      verified
        ? "\nPHP completion tracing test PASSED."
        : "\nPHP completion tracing test FAILED."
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
    "Starting PHP completion tracing verification...";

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