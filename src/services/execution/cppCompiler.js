import { compile } from "browsercc";

const MAX_GENERATED_CODE_LENGTH = 500000;

const LANGUAGE_CONFIG = {
  c: {
    fileName: "main.c",
    flags: ["-std=c17", "-O0"],
  },

  cpp: {
    fileName: "main.cpp",
    flags: [
      "-std=c++20",
      "-O0",
      "-fno-exceptions",
    ],
  },
};

export async function compileCppProgram(
  language,
  source
) {
  if (
    !Object.prototype.hasOwnProperty.call(
      LANGUAGE_CONFIG,
      language
    )
  ) {
    throw new Error(
      "Unsupported compiler language."
    );
  }

  if (
    typeof source !== "string" ||
    !source.trim()
  ) {
    throw new Error(
      "Source code cannot be empty."
    );
  }

  if (
    source.length >
    MAX_GENERATED_CODE_LENGTH
  ) {
    throw new Error(
      "Generated tracing program is too large."
    );
  }

  const config = LANGUAGE_CONFIG[language];

  try {
    const result = await compile({
      source,
      fileName: config.fileName,
      flags: [...config.flags],
    });

    const diagnostics = String(
      result.compileOutput || ""
    ).slice(0, 20000);

    if (!result.module) {
      return {
        language,
        success: false,
        module: null,
        diagnostics,
        error:
          diagnostics ||
          `${language.toUpperCase()} compilation failed.`,
      };
    }

    return {
      language,
      success: true,
      module: result.module,
      diagnostics,
      error: null,
    };

  } catch (error) {
    throw new Error(
      `Compiler initialization failed: ${
        error?.message || error
      }`
    );
  }
}