import Parser from "php-parser/dist/php-parser.js";
import MagicString from "magic-string";

const MAX_CODE_LENGTH = 10000;

const SUPPORTED_STATEMENTS = new Set([
  "expressionstatement",
  "echo",
]);

function createTraceIdentifier() {
  const bytes = new Uint8Array(16);

  crypto.getRandomValues(bytes);

  const identifier = Array.from(bytes)
    .map((byte) =>
      byte.toString(16).padStart(2, "0")
    )
    .join("");

  return `__codeverse_trace_${identifier}`;
}

export function instrumentPHP(code) {
  if (typeof code !== "string" || !code.trim()) {
    throw new Error("PHP code cannot be empty.");
  }

  if (code.length > MAX_CODE_LENGTH) {
    throw new Error(
      "PHP code cannot exceed 10,000 characters."
    );
  }

  const parser = new Parser({
    parser: {
      version: "8.4",
      suppressErrors: false,
    },
    ast: {
      withPositions: true,
    },
  });

  const hasOpeningTag = /^\s*<\?php\b/i.test(code);

  let ast;

  try {
    ast = hasOpeningTag
      ? parser.parseCode(code)
      : parser.parseEval(code);
  } catch (error) {
    throw new SyntaxError(
      error.message || "Invalid PHP syntax."
    );
  }

  const source = new MagicString(code);

  const traceName = createTraceIdentifier();

  let statementCount = 0;

  for (const node of ast.children || []) {
    if (!SUPPORTED_STATEMENTS.has(node.kind)) {
      throw new Error(
        `PHP tracing does not yet support "${node.kind}" statements.`
      );
    }

    if (!node.loc?.start || !node.loc?.end) {
      throw new Error(
        "Unable to identify PHP statement positions."
      );
    }

    const line = node.loc.start.line;
    const offset = node.loc.start.offset;

    source.appendLeft(
      offset,
      `\\${traceName}(${line}, get_defined_vars()); `
    );

    statementCount++;
  }

  if (statementCount === 0) {
    throw new Error(
      "No supported PHP statements found."
    );
  }

  return {
    language: "php",
    traceName,
    instrumentedCode: source.toString(),
    statementCount,
    hasOpeningTag,
  };
}