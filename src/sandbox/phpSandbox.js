import { executePHP } from "../services/execution/phpExecution";

const APP_ORIGIN =
  "https://codeverse-olive-three.vercel.app";

const runButton =
  document.getElementById("run-test");

const outputElement =
  document.getElementById("output");

let running = false;

function log(message) {
  outputElement.textContent += `\n${message}`;
}

function finalStep(result) {
  return result.steps.at(-1);
}

function completed(result) {
  return (
    result.success === true &&
    finalStep(result)?.event === "complete" &&
    result.steps.filter(
      (step) => step.event === "complete"
    ).length === 1
  );
}

function failed(result) {
  return (
    result.success === false &&
    typeof result.error === "string" &&
    result.error.length > 0 &&
    !result.steps.some(
      (step) => step.event === "complete"
    )
  );
}

function errorContains(result, text) {
  return String(result.error || "")
    .toLowerCase()
    .includes(text.toLowerCase());
}

function hasSnapshot(result, expected) {
  return result.steps.some((step) =>
    Object.entries(expected).every(
      ([name, value]) =>
        step.variables?.[name] === value
    )
  );
}

function createTestCases() {
  const isolationFile =
    "/tmp/codeverse-isolation-" +
    crypto.getRandomValues(
      new Uint32Array(2)
    ).join("-") +
    ".txt";

  return [
    {
      name: "Basic arithmetic",

      code: `<?php
$x = 10;
$y = 20;
$sum = $x + $y;
echo $sum;
`,

      verify: (result) =>
        completed(result) &&
        result.output === "30" &&
        finalStep(result).variables.sum === "30",
    },

    {
      name: "Elseif branch",

      code: `<?php
$x = 5;

if ($x > 5) {
    echo "IF";
} elseif ($x == 5) {
    echo "ELSEIF";
} else {
    echo "ELSE";
}
`,

      verify: (result) =>
        completed(result) &&
        result.output === "ELSEIF",
    },

    {
      name: "Else branch",

      code: `<?php
$x = 2;

if ($x > 5) {
    echo "IF";
} elseif ($x == 5) {
    echo "ELSEIF";
} else {
    echo "ELSE";
}
`,

      verify: (result) =>
        completed(result) &&
        result.output === "ELSE",
    },

    {
      name: "Final assignment snapshot",

      code: `<?php
$x = 10;
$x = $x + 5;
`,

      verify: (result) =>
        completed(result) &&
        result.output === "" &&
        finalStep(result).variables.x === "15",
    },

    {
      name: "Loop and function regression",

      code: `<?php
function add($a, $b) {
    $sum = $a + $b;
    return $sum;
}

$total = 0;

for ($i = 1; $i <= 3; $i++) {
    $total = add($total, $i);
}

echo $total;
`,

      verify: (result) =>
        completed(result) &&
        result.output === "6" &&
        finalStep(result).variables.total === "6" &&
        hasSnapshot(result, {
          a: "3",
          b: "3",
          sum: "6",
        }) &&
        !Object.hasOwn(
          finalStep(result).variables,
          "sum"
        ),
    },

    {
      name: "Invalid PHP syntax",

      code: `<?php
$x = ;
echo $x;
`,

      verify: (result) =>
        failed(result) &&
        result.steps.length === 0 &&
        /syntax|parse|unexpected/i.test(
          result.error
        ),
    },

    {
      name: "Division by zero",

      code: `<?php
$x = 10;
$y = 0;
$result = $x / $y;
echo $result;
`,

      verify: (result) =>
        failed(result) &&
        errorContains(result, "division by zero"),
    },

    {
      name: "Undefined function runtime error",

      code: `<?php
$x = 10;
codeverse_unknown_function();
`,

      verify: (result) =>
        failed(result) &&
        errorContains(result, "undefined function"),
    },

    {
      name: "Infinite loop protection",

      code: `<?php
$x = 0;

while (true) {
    $x++;
}
`,

      verify: (result) =>
        failed(result) &&
        errorContains(
          result,
          "Maximum execution steps exceeded"
        ) &&
        result.steps.length === 500,
    },

    {
      name: "Empty infinite loop protection",

      code: `<?php
while (true) {
}
`,

      verify: (result) =>
        failed(result) &&
        errorContains(
          result,
          "Maximum execution steps exceeded"
        ) &&
        result.steps.length === 500,
    },

    {
      name: "500-step boundary",

      code: `<?php
${"$x = 1;\n".repeat(500)}`,

      verify: (result) =>
        completed(result) &&
        result.steps.length === 501 &&
        finalStep(result).stepNumber === 501 &&
        finalStep(result).variables.x === "1",
    },

    {
      name: "501-step limit",

      code: `<?php
${"$x = 1;\n".repeat(501)}`,

      verify: (result) =>
        failed(result) &&
        result.steps.length === 500 &&
        errorContains(
          result,
          "Maximum execution steps exceeded"
        ),
    },

    {
      name: "Console output limit",

      code: `<?php
echo str_repeat("A", 10001);
`,

      verify: (result) =>
        failed(result) &&
        errorContains(
          result,
          "Maximum console output exceeded"
        ) &&
        result.output.length <= 10000,
    },

    {
      name: "Virtual filesystem write",

      code: `<?php
file_put_contents(
    "${isolationFile}",
    "CODEVERSE_TEST"
);

echo file_get_contents(
    "${isolationFile}"
);
`,

      verify: (result) =>
        completed(result) &&
        result.output === "CODEVERSE_TEST",
    },

    {
      name: "Virtual filesystem isolation",

      code: `<?php
if (file_exists("${isolationFile}")) {
    echo "FILE_EXISTS";
} else {
    echo "ISOLATED";
}
`,

      verify: (result) =>
        completed(result) &&
        result.output === "ISOLATED",
    },

    {
      name: "Unsupported PHP syntax",

      code: `<?php
class Example {
    public function hello() {
        return "Hello";
    }
}
`,

      verify: (result) =>
        failed(result) &&
        errorContains(result, "class") &&
        result.steps.length === 0,
    },
  ];
}

async function runTest() {
  if (running) return;

  if (window.location.origin !== APP_ORIGIN) {
    outputElement.textContent =
      "This test is configured for the CODEVERSE production website.";

    return;
  }

  running = true;
  runButton.disabled = true;

  outputElement.textContent =
    "Starting automated PHP execution tests...";

  const startedAt = performance.now();

  let passed = 0;
  let failedCount = 0;

  const results = [];

  try {
    const tests = createTestCases();

    log(`Total test cases: ${tests.length}`);

    for (let index = 0; index < tests.length; index++) {
      const test = tests[index];

      log(
        `\n[${index + 1}/${tests.length}] ${test.name}`
      );

      try {
        const result = await executePHP(
          test.code,
          {
            onStatus: (message) => {
              log("  " + message);
            },
          }
        );

        const success = test.verify(result);

        if (success) {
          passed++;
        } else {
          failedCount++;
        }

        results.push({
          name: test.name,
          passed: success,
        });

        log(
          success
            ? "  PASS"
            : "  FAIL"
        );

        log(
          `  Records: ${result.steps.length}`
        );

        if (result.output) {
          log(
            "  Output: " +
            result.output.slice(0, 100)
          );
        }

        if (result.error) {
          log(
            "  Runtime message: " +
            result.error.slice(0, 500)
          );
        }

        if (!success) {
          log(
            "  Final record: " +
            JSON.stringify(
              finalStep(result) || null
            ).slice(0, 1000)
          );
        }

      } catch (error) {
        failedCount++;

        results.push({
          name: test.name,
          passed: false,
        });

        log(
          "  FAIL - Execution service error: " +
          (error?.message || "Unknown error")
        );
      }
    }

    log("\n==============================");
    log("FINAL PHP TEST REPORT");
    log("==============================");

    for (const result of results) {
      log(
        `${result.passed ? "PASS" : "FAIL"} - ${result.name}`
      );
    }

    log(`\nTotal tests: ${tests.length}`);
    log(`Passed: ${passed}`);
    log(`Failed: ${failedCount}`);

    const duration =
      (performance.now() - startedAt) / 1000;

    log(
      `Duration: ${duration.toFixed(2)} seconds`
    );

    log(
      failedCount === 0
        ? "\nALL PHP EXECUTION TESTS PASSED."
        : "\nSOME PHP EXECUTION TESTS FAILED."
    );

  } catch (error) {
    log(
      "\nTest suite error: " +
      (error?.message || "Unknown error")
    );

  } finally {
    running = false;
    runButton.disabled = false;
  }
}

runButton.addEventListener("click", runTest);