import {
  getLanguageConfig,
  getAvailableLanguages,
  isLanguageAvailable,
} from "./languageRegistry";

import { executeInSandbox } from "./sandboxExecution";

// Temporary runtime verification mode
const RUNTIME_VERIFICATION_MODE = true;

const NEW_RUNTIMES = new Set([
  "c",
  "cpp",
  "csharp",
]);

const VERIFICATION_PROGRAMS = {
  c: [
    `#include <stdio.h>
int main(void) {
  int x = 5;
  int y = 10;
  int total = x + y;
  printf("%d\\n", total);
  return 0;
}`,

    `#include <stdio.h>
int main(void) {
  int total = 0;
  for (int n = 1; n <= 3; n++) {
    total += n;
    printf("%d\\n", total);
  }
  return 0;
}`,

    `#include <stdio.h>
int main(void) {
  int score = 75;
  if (score >= 50) {
    printf("Pass\\n");
  } else {
    printf("Fail\\n");
  }
  return 0;
}`,
  ],

  cpp: [
    `#include <iostream>
int main() {
  int x = 5;
  int y = 10;
  int total = x + y;
  std::cout << total << std::endl;
  return 0;
}`,

    `#include <iostream>
int main() {
  int total = 0;
  for (int n = 1; n <= 3; n++) {
    total += n;
    std::cout << total << std::endl;
  }
  return 0;
}`,

    `#include <iostream>
int main() {
  int score = 75;
  if (score >= 50) {
    std::cout << "Pass" << std::endl;
  } else {
    std::cout << "Fail" << std::endl;
  }
  return 0;
}`,
  ],

  csharp: [
    `using System;
class Program {
  static void Main() {
    int x = 5;
    int y = 10;
    int total = x + y;
    Console.WriteLine(total);
  }
}`,

    `using System;
class Program {
  static void Main() {
    int total = 0;
    for (int n = 1; n <= 3; n++) {
      total += n;
      Console.WriteLine(total);
    }
  }
}`,

    `using System;
class Program {
  static void Main() {
    int score = 75;
    if (score >= 50) {
      Console.WriteLine("Pass");
    } else {
      Console.WriteLine("Fail");
    }
  }
}`,
  ],
};

function normalizeCode(code) {
  return code.replace(/\r\n/g, "\n").trim();
}

function getVerificationProgram(language, code) {
  const programs =
    VERIFICATION_PROGRAMS[language] ?? [];

  const normalized = normalizeCode(code);

  return programs.find(
    (program) =>
      normalizeCode(program) === normalized
  );
}

export async function executeCode(language, code) {
  const config = getLanguageConfig(language);

  if (!config) {
    throw new Error(
      "Unsupported programming language."
    );
  }

  if (
    typeof code !== "string" ||
    !code.trim()
  ) {
    throw new Error("Code cannot be empty.");
  }

  if (!config.enabled) {
    throw new Error(
      `${config.label} execution is currently unavailable. Support for this language is under development.`
    );
  }

  if (
    config.maxCodeLength &&
    code.length > config.maxCodeLength
  ) {
    throw new Error(
      `${config.label} code cannot exceed ${config.maxCodeLength.toLocaleString()} characters.`
    );
  }

  let sourceCode = code;

  // Restrict new runtimes to built-in examples
  // during initial live verification.
  if (
    RUNTIME_VERIFICATION_MODE &&
    NEW_RUNTIMES.has(config.id)
  ) {
    const verifiedProgram =
      getVerificationProgram(config.id, code);

    if (!verifiedProgram) {
      throw new Error(
        `${config.label} is currently in runtime verification mode. Please select the Variables, For Loop, or If / Else example to test execution. Custom code execution is not enabled yet.`
      );
    }

    sourceCode = verifiedProgram;
  }

  switch (config.engine) {
    case "browser": {
      if (config.id === "php") {
        const { executePHP } = await import(
          "./phpExecution"
        );

        return await executePHP(sourceCode);
      }

      if (config.id === "java") {
        const { executeJava } = await import(
          "./javaExecution"
        );

        return await executeJava(sourceCode);
      }

      if (
        config.id === "c" ||
        config.id === "cpp"
      ) {
        const { executeCpp } = await import(
          "./cppExecution"
        );

        return await executeCpp(
          config.id,
          sourceCode
        );
      }

      if (config.id === "csharp") {
        const { executeCSharp } = await import(
          "./csharpExecution"
        );

        return await executeCSharp(sourceCode);
      }

      return await executeInSandbox(
        sourceCode,
        config
      );
    }

    case "server":
      throw new Error(
        `${config.label} requires a compatible execution server.`
      );

    default:
      throw new Error(
        `No execution engine configured for ${config.label}.`
      );
  }
}

export function getExecutionInfo(language) {
  const config = getLanguageConfig(language);

  if (!config) {
    return {
      supported: false,
      available: false,
      engine: null,
      verificationMode: false,
      message: "Unsupported programming language.",
    };
  }

  const verificationMode =
    config.enabled &&
    RUNTIME_VERIFICATION_MODE &&
    NEW_RUNTIMES.has(config.id);

  return {
    supported: true,
    available: config.enabled,
    language: config.id,
    label: config.label,
    engine: config.engine,
    verificationMode,

    message: !config.enabled
      ? `${config.label} execution is under development.`
      : verificationMode
        ? `${config.label} runtime verification is available using built-in examples.`
        : `${config.label} execution is available.`,
  };
}

export {
  getAvailableLanguages,
  isLanguageAvailable,
};