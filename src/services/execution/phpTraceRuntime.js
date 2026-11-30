const MAX_STEPS = 500;
const MAX_VARIABLES = 50;
const MAX_VARIABLE_LENGTH = 200;
const MAX_OUTPUT_LENGTH = 10000;

export function createPHPTraceRuntime(traceName) {
  if (!/^__codeverse_trace_[a-f0-9]{32}$/.test(traceName)) {
    throw new Error("Invalid PHP trace identifier.");
  }

  return `
function ${traceName}($line, $variables, $event = "line") {
    static $stepNumber = 0;
    static $completed = false;

    if ($completed) {
        throw new \\RuntimeException(
            "Execution trace is already complete."
        );
    }

    if ($event !== "line" && $event !== "complete") {
        throw new \\RuntimeException(
            "Invalid execution trace event."
        );
    }

    if ($event === "line" && $stepNumber >= ${MAX_STEPS}) {
        throw new \\RuntimeException(
            "Maximum execution steps exceeded."
        );
    }

    if ($stepNumber >= ${MAX_STEPS + 1}) {
        throw new \\RuntimeException(
            "Maximum execution steps exceeded."
        );
    }

    $stepNumber++;

    $snapshot = [];

    $excluded = [
        "GLOBALS",
        "_SERVER",
        "_GET",
        "_POST",
        "_FILES",
        "_COOKIE",
        "_SESSION",
        "_REQUEST",
        "_ENV",
        "argc",
        "argv"
    ];

    foreach ($variables as $name => $value) {
        if (in_array($name, $excluded, true)) {
            continue;
        }

        if (str_starts_with($name, "__codeverse_")) {
            continue;
        }

        if (count($snapshot) >= ${MAX_VARIABLES}) {
            break;
        }

        if (is_object($value)) {
            $formatted = "Object(" . get_class($value) . ")";
        } elseif (is_array($value)) {
            $formatted = "Array(" . count($value) . ")";
        } elseif (is_resource($value)) {
            $formatted = "Resource";
        } elseif (is_string($value)) {
            $formatted = $value;
        } else {
            $formatted = var_export($value, true);
        }

        $snapshot[$name] = substr(
            $formatted,
            0,
            ${MAX_VARIABLE_LENGTH}
        );
    }

    $output = ob_get_contents();

    if ($output === false) {
        $output = "";
    }

    if (strlen($output) > ${MAX_OUTPUT_LENGTH}) {
        throw new \\RuntimeException(
            "Maximum console output exceeded."
        );
    }

    $record = [
        "stepNumber" => $stepNumber,
        "lineNumber" => $line,
        "event" => $event,
        "variables" => (object) $snapshot,
        "output" => $output,
        "explanation" => $event === "complete"
            ? "Program execution completed."
            : "Executing line " . $line
    ];

    $written = file_put_contents(
        "/tmp/${traceName}.jsonl",
        json_encode(
            $record,
            JSON_INVALID_UTF8_SUBSTITUTE |
            JSON_PARTIAL_OUTPUT_ON_ERROR
        ) . PHP_EOL,
        FILE_APPEND
    );

    if ($written === false) {
        throw new \\RuntimeException(
            "Unable to save execution trace."
        );
    }

    if ($event === "complete") {
        $completed = true;
    }
}
`;
}