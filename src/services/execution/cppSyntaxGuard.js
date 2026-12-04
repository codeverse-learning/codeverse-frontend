const ALLOWED_TYPES = new Set([
  "int",
  "short",
  "long",
  "long long",
  "unsigned",
  "unsigned int",
  "unsigned long",
  "unsigned long long",
  "float",
  "double",
  "long double",
  "char",
  "bool",
  "_Bool",
]);

const BINARY_OPERATORS = new Set([
  "+", "-", "*", "/", "%",
  "==", "!=", "<", "<=", ">", ">=",
  "&&", "||",
]);

const ASSIGNMENT_OPERATORS = new Set([
  "=", "+=", "-=", "*=", "/=", "%=",
]);

function reject(node, message) {
  const line = node.startPosition.row + 1;
  throw new Error(`Line ${line}: ${message}`);
}

function children(node) {
  return node.namedChildren.filter(
    (child) => child.type !== "comment"
  );
}

function operatorOf(node) {
  return (
    node.childForFieldName("operator")?.text ??
    node.children.find(
      (child) =>
        BINARY_OPERATORS.has(child.text) ||
        ASSIGNMENT_OPERATORS.has(child.text) ||
        ["++", "--", "!", "<<"].includes(child.text)
    )?.text
  );
}

function validateIdentifier(node, variables) {
  const name = node.text;

  if (
    !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name) ||
    name.startsWith("cvtrace_") ||
    !variables.has(name)
  ) {
    reject(node, `Unsupported identifier: ${name}`);
  }
}

function validateString(node) {
  if (
    node.type !== "string_literal" ||
    !/^"(?:[^"\\\r\n]|\\[nrt"\\])*"$/.test(node.text) ||
    node.text.length > 1000
  ) {
    reject(node, "Unsupported string literal.");
  }
}

function validateExpression(node, variables) {
  if (!node) return;

  switch (node.type) {
    case "identifier":
      validateIdentifier(node, variables);
      return;

    case "number_literal":
      if (
        !/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fF]?$/.test(
          node.text
        )
      ) {
        reject(node, "Unsupported numeric literal.");
      }
      return;

    case "char_literal":
      if (
        !/^'(?:[^'\\\r\n]|\\[nrt'\\])'$/.test(
          node.text
        )
      ) {
        reject(node, "Unsupported character literal.");
      }
      return;

    case "true":
    case "false":
      return;

    case "parenthesized_expression": {
      const parts = children(node);

      if (parts.length !== 1) {
        reject(node, "Invalid expression.");
      }

      validateExpression(parts[0], variables);
      return;
    }

    case "binary_expression": {
      const operator = operatorOf(node);

      if (!BINARY_OPERATORS.has(operator)) {
        reject(node, "Unsupported binary operator.");
      }

      validateExpression(
        node.childForFieldName("left"),
        variables
      );

      validateExpression(
        node.childForFieldName("right"),
        variables
      );

      return;
    }

    case "unary_expression": {
      const operator = operatorOf(node);

      if (!["+", "-", "!"].includes(operator)) {
        reject(node, "Unsupported unary operator.");
      }

      validateExpression(
        node.childForFieldName("argument"),
        variables
      );

      return;
    }

    default:
      reject(
        node,
        `Unsupported expression: ${node.type}`
      );
  }
}

function validateMutation(node, variables) {
  if (node.type === "assignment_expression") {
    const left = node.childForFieldName("left");
    const right = node.childForFieldName("right");

    if (
      left?.type !== "identifier" ||
      !ASSIGNMENT_OPERATORS.has(operatorOf(node))
    ) {
      reject(node, "Unsupported assignment.");
    }

    validateIdentifier(left, variables);
    validateExpression(right, variables);
    return;
  }

  if (node.type === "update_expression") {
    const argument =
      node.childForFieldName("argument");

    if (
      argument?.type !== "identifier" ||
      !["++", "--"].includes(operatorOf(node))
    ) {
      reject(node, "Unsupported update expression.");
    }

    validateIdentifier(argument, variables);
    return;
  }

  validateExpression(node, variables);
}

function validateDeclaration(node, variables) {
  const type = node
    .childForFieldName("type")
    ?.text.trim()
    .replace(/\s+/g, " ");

  if (!ALLOWED_TYPES.has(type)) {
    reject(node, "Only primitive variables are supported.");
  }

  const parts = children(node);

  const declarations = parts.filter(
    (child) => child.type === "init_declarator"
  );

  if (
    declarations.length !== 1 ||
    parts.length !== 2
  ) {
    reject(
      node,
      "Declare one initialized variable per statement."
    );
  }

  const declaration = declarations[0];

  const identifier =
    declaration.childForFieldName("declarator");

  const value =
    declaration.childForFieldName("value");

  if (
    identifier?.type !== "identifier" ||
    !value
  ) {
    reject(node, "Invalid variable declaration.");
  }

  const name = identifier.text;

  if (
    !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name) ||
    name.startsWith("cvtrace_") ||
    variables.has(name) ||
    [
      "main", "printf", "std", "cout", "endl",
      "stdin", "stdout", "stderr", "NULL",
      "EOF", "true", "false",
    ].includes(name)
  ) {
    reject(identifier, "Invalid or duplicate variable name.");
  }

  // Validate before registering the variable.
  // Prevents self-referencing initializers.
  validateExpression(value, variables);

  variables.set(name, type);

  if (variables.size > 50) {
    reject(node, "Maximum variable count exceeded.");
  }
}

function validatePrintf(node, variables) {
  const fn = node.childForFieldName("function");
  const args = node.childForFieldName("arguments");

  if (fn?.text !== "printf" || !args) {
    reject(node, "Only printf output is supported.");
  }

  const values = children(args);

  if (!values.length) {
    reject(node, "printf requires a format string.");
  }

  validateString(values[0]);

  const format = values[0].text.slice(1, -1);

  // Restrict format specifiers to a small,
  // explicitly supported set.
  const specifiers = [];

  for (let i = 0; i < format.length; i++) {
    if (format[i] !== "%") continue;

    const next = format[++i];

    if (next === "%") continue;

    if (!["d", "i", "u", "f", "c"].includes(next)) {
      reject(node, "Unsupported printf format specifier.");
    }

    specifiers.push(next);
  }

  if (specifiers.length !== values.length - 1) {
    reject(node, "printf argument count does not match.");
  }

  const formatTypes = {
    d: ["int", "short", "char", "bool", "_Bool"],
    i: ["int", "short", "char", "bool", "_Bool"],
    u: ["unsigned", "unsigned int"],
    f: ["float", "double"],
    c: ["int", "short", "char"],
  };

  specifiers.forEach((specifier, index) => {
    const argument = values[index + 1];

    // Require known variable types to prevent
    // incompatible variadic arguments.
    if (argument.type !== "identifier") {
      reject(
        argument,
        "Use a declared variable as a printf value."
      );
    }

    validateIdentifier(argument, variables);

    const type = variables.get(argument.text);

    if (!formatTypes[specifier].includes(type)) {
      reject(
        argument,
        `Variable type does not match %${specifier}.`
      );
    }
  });
}

function validateCout(node, variables) {
  function visit(part) {
    if (
      part.type === "binary_expression" &&
      operatorOf(part) === "<<"
    ) {
      const left = part.childForFieldName("left");
      const right = part.childForFieldName("right");

      visit(left);

      if (right.text === "std::endl") return;

      if (right.type === "string_literal") {
        validateString(right);
        return;
      }

      validateExpression(right, variables);
      return;
    }

    if (part.text !== "std::cout") {
      reject(part, "Output must begin with std::cout.");
    }
  }

  visit(node);
}

export function validateCppSyntax(language, root, source) {
  if (!["c", "cpp"].includes(language)) {
    throw new Error("Unsupported C/C++ language.");
  }

  if (
    /[^\x09\x0A\x0D\x20-\x7E]/.test(source) ||
    /\\[ \t]*\r?\n/.test(source) ||
    /\\[uU]/.test(source) ||
    /\?\?/.test(source) ||
    /%:|<:|:>|<%|%>/.test(source) ||
    /\bcvtrace_\w*/.test(source)
  ) {
    throw new Error(
      "Source contains unsupported or reserved syntax."
    );
  }

  function walkBlock(block, inherited, loopDepth = 0) {
    if (block?.type !== "compound_statement") {
      reject(block ?? root, "Use braces around statement bodies.");
    }

    const variables = new Map(inherited);

    for (const statement of children(block)) {
      walkStatement(statement, variables, loopDepth);
    }
  }

  function validateCondition(node, variables) {
    if (!node) {
      throw new Error("Missing condition.");
    }

    if (node.type === "condition_clause") {
      const parts = children(node);

      if (parts.length !== 1) {
        reject(node, "Unsupported condition.");
      }

      validateExpression(parts[0], variables);
      return;
    }

    validateExpression(node, variables);
  }

  function walkStatement(node, variables, loopDepth) {
    switch (node.type) {
      case "declaration":
        validateDeclaration(node, variables);
        return;

      case "expression_statement": {
        const parts = children(node);

        if (!parts.length) return;

        if (parts.length !== 1) {
          reject(node, "Unsupported statement.");
        }

        const expression = parts[0];

        if (expression.type === "call_expression") {
          if (language !== "c") {
            reject(expression, "Use std::cout for C++ output.");
          }

          validatePrintf(expression, variables);
          return;
        }

        if (
          language === "cpp" &&
          expression.type === "binary_expression" &&
          operatorOf(expression) === "<<"
        ) {
          validateCout(expression, variables);
          return;
        }

        validateMutation(expression, variables);
        return;
      }

      case "compound_statement":
        walkBlock(node, variables, loopDepth);
        return;

      case "if_statement": {
        validateCondition(
          node.childForFieldName("condition"),
          variables
        );

        walkBlock(
          node.childForFieldName("consequence"),
          variables,
          loopDepth
        );

        let alternative =
          node.childForFieldName("alternative");

        if (alternative?.type === "else_clause") {
          alternative = children(alternative)[0];
        }

        if (alternative?.type === "if_statement") {
          walkStatement(
            alternative,
            new Map(variables),
            loopDepth
          );
        } else if (alternative) {
          walkBlock(
            alternative,
            variables,
            loopDepth
          );
        }

        return;
      }

      case "for_statement": {
        const scoped = new Map(variables);

        const initializer =
          node.childForFieldName("initializer");

        if (initializer?.type === "declaration") {
          validateDeclaration(initializer, scoped);
        } else if (initializer) {
          validateMutation(initializer, scoped);
        }

        const condition =
          node.childForFieldName("condition");

        if (condition) {
          validateCondition(condition, scoped);
        }

        const update =
          node.childForFieldName("update");

        if (update) {
          validateMutation(update, scoped);
        }

        walkBlock(
          node.childForFieldName("body"),
          scoped,
          loopDepth + 1
        );

        return;
      }

      case "while_statement":
      case "do_statement":
        validateCondition(
          node.childForFieldName("condition"),
          variables
        );

        walkBlock(
          node.childForFieldName("body"),
          variables,
          loopDepth + 1
        );

        return;

      case "break_statement":
      case "continue_statement":
        if (!loopDepth) {
          reject(node, "Statement must be inside a loop.");
        }
        return;

      case "return_statement": {
        const parts = children(node);

        if (
          parts.length !== 1 ||
          parts[0].text !== "0"
        ) {
          reject(node, "Use return 0 in main.");
        }

        return;
      }

      default:
        reject(
          node,
          `Unsupported statement: ${node.type}`
        );
    }
  }

  let mainFound = false;

  const allowedHeader =
    language === "c"
      ? /^#\s*include\s*<stdio\.h>\s*$/
      : /^#\s*include\s*<iostream>\s*$/;

  for (const node of children(root)) {
    if (node.type === "preproc_include") {
      if (!allowedHeader.test(node.text.trim())) {
        reject(node, "Unsupported header file.");
      }

      continue;
    }

    if (
      node.type !== "function_definition" ||
      mainFound
    ) {
      reject(node, "Only one main function is supported.");
    }

    const body = node.childForFieldName("body");

    if (!body) {
      reject(node, "Missing main function body.");
    }

    const signature = source
      .slice(node.startIndex, body.startIndex)
      .trim();

    if (!/^int\s+main\s*\(\s*(?:void)?\s*\)$/.test(signature)) {
      reject(node, "Use int main() or int main(void).");
    }

    mainFound = true;

    walkBlock(body, new Map());
  }

  if (!mainFound) {
    throw new Error("A main function is required.");
  }
}
