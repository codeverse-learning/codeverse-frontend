import Parser from "php-parser/dist/php-parser.js";
import MagicString from "magic-string";

const MAX_CODE_LENGTH = 10000;

const SIMPLE_STATEMENTS = new Set([
  "expressionstatement",
  "echo",
  "return",
  "break",
  "continue",
]);

const LOOP_STATEMENTS = new Set([
  "for",
  "while",
  "do",
  "foreach",
]);

const UNSUPPORTED_NODES = new Set([
  "namespace",
  "declare",
  "goto",
  "label",
  "eval",
  "include",
  "closure",
  "arrowfunc",
  "class",
  "trait",
  "interface",
  "enum",
  "halt",
  "inline",
  "yield",
  "yieldfrom",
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

function validateAST(node) {
  if (!node || typeof node !== "object") {
    return;
  }

  if (Array.isArray(node)) {
    node.forEach(validateAST);
    return;
  }

  if (UNSUPPORTED_NODES.has(node.kind)) {
    throw new Error(
      `PHP tracing does not yet support "${node.kind}".`
    );
  }

  for (const [key, value] of Object.entries(node)) {
    if (key !== "loc") {
      validateAST(value);
    }
  }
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

  const hasOpeningTag =
    /^\s*<\?php\b/i.test(code);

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

  validateAST(ast);

  const source = new MagicString(code);

  const traceName = createTraceIdentifier();

  let statementCount = 0;

  function createTraceCall(line) {
    return `\\${traceName}(${line}, get_defined_vars()); `;
  }

  function getPosition(node) {
    const start = node?.loc?.start;
    const end = node?.loc?.end;

    if (
      !start ||
      !end ||
      !Number.isInteger(start.offset) ||
      !Number.isInteger(end.offset)
    ) {
      throw new Error(
        "Unable to identify PHP statement positions."
      );
    }

    return { start, end };
  }

  function insertTrace(node) {
    const { start } = getPosition(node);

    source.appendLeft(
      start.offset,
      createTraceCall(start.line)
    );

    statementCount++;
  }

  function instrumentBlock(block, entryLine = null) {
    if (!block || block.kind !== "block") {
      throw new Error(
        "PHP tracing currently requires curly braces around statement bodies."
      );
    }

    const { start } = getPosition(block);

    if (code[start.offset] !== "{") {
      throw new Error(
        "PHP tracing currently supports standard curly-brace blocks only."
      );
    }

    if (entryLine !== null) {
      source.appendLeft(
        start.offset + 1,
        ` ${createTraceCall(entryLine)}`
      );

      statementCount++;
    }

    for (const child of block.children || []) {
      instrumentStatement(child);
    }
  }

  function instrumentIf(node, isAlternate = false) {
    if (node.shortForm) {
      throw new Error(
        "Alternative PHP condition syntax is not yet supported."
      );
    }

    if (!isAlternate) {
      insertTrace(node);
    }

    instrumentBlock(
      node.body,
      isAlternate ? node.loc.start.line : null
    );

    if (node.alternate) {
      if (node.alternate.kind === "if") {
        instrumentIf(node.alternate, true);
      } else {
        instrumentBlock(node.alternate);
      }
    }
  }

  function instrumentLoop(node) {
    if (node.shortForm) {
      throw new Error(
        "Alternative PHP loop syntax is not yet supported."
      );
    }

    insertTrace(node);

    instrumentBlock(
      node.body,
      node.loc.start.line
    );
  }

  function instrumentFunction(node) {
    if (!node.body) {
      throw new Error(
        "PHP function body is required."
      );
    }

    instrumentBlock(
      node.body,
      node.loc.start.line
    );
  }

  function instrumentStatement(node) {
    if (!node) return;

    if (SIMPLE_STATEMENTS.has(node.kind)) {
      insertTrace(node);
      return;
    }

    if (LOOP_STATEMENTS.has(node.kind)) {
      instrumentLoop(node);
      return;
    }

    switch (node.kind) {
      case "if":
        instrumentIf(node);
        break;

      case "function":
        instrumentFunction(node);
        break;

      case "block":
        instrumentBlock(node);
        break;

      default:
        throw new Error(
          `PHP tracing does not yet support "${node.kind}" statements.`
        );
    }
  }

  for (const node of ast.children || []) {
    instrumentStatement(node);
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