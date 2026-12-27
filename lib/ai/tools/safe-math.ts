/**
 * Safe deterministic arithmetic evaluator without eval() or new Function()
 */
export function evaluateSafeMath(expression: string): number {
  const sanitized = expression.replace(/\s+/g, "");
  if (!sanitized) {
    throw new Error("Empty expression.");
  }

  // Tokens: numbers, operators, parens, functions
  const tokens = tokenize(sanitized);
  let pos = 0;

  function peek(): string | null {
    return pos < tokens.length ? tokens[pos] : null;
  }

  function consume(expected?: string): string {
    const t = tokens[pos];
    if (expected && t !== expected) {
      throw new Error(`Expected '${expected}', got '${t}'`);
    }
    pos++;
    return t;
  }

  // Grammar:
  // Expr -> AddSub
  // AddSub -> MulDiv (('+' | '-') MulDiv)*
  // MulDiv -> Power (('*' | '/' | '%') Power)*
  // Power -> Primary ('^' Power)?
  // Primary -> Number | '(' Expr ')' | '-' Primary | FunctionCall

  function parseExpression(): number {
    return parseAddSub();
  }

  function parseAddSub(): number {
    let value = parseMulDiv();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseMulDiv();
      if (op === "+") value += right;
      else value -= right;
    }
    return value;
  }

  function parseMulDiv(): number {
    let value = parsePower();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = consume();
      const right = parsePower();
      if (op === "*") {
        value *= right;
      } else if (op === "/") {
        if (right === 0) throw new Error("Division by zero.");
        value /= right;
      } else if (op === "%") {
        if (right === 0) throw new Error("Modulo by zero.");
        value %= right;
      }
    }
    return value;
  }

  function parsePower(): number {
    const value = parsePrimary();
    if (peek() === "^") {
      consume("^");
      const exponent = parsePower();
      return Math.pow(value, exponent);
    }
    return value;
  }

  function parsePrimary(): number {
    const token = peek();
    if (!token) throw new Error("Unexpected end of mathematical expression.");

    // Unary minus
    if (token === "-") {
      consume("-");
      return -parsePrimary();
    }

    // Unary plus
    if (token === "+") {
      consume("+");
      return parsePrimary();
    }

    // Parentheses
    if (token === "(") {
      consume("(");
      const inner = parseExpression();
      consume(")");
      return inner;
    }

    // Known safe math functions
    if (["sqrt", "abs", "round", "ceil", "floor", "log", "exp"].includes(token)) {
      const fn = consume();
      consume("(");
      const arg = parseExpression();
      consume(")");
      switch (fn) {
        case "sqrt":
          if (arg < 0) throw new Error("Square root of negative number.");
          return Math.sqrt(arg);
        case "abs":
          return Math.abs(arg);
        case "round":
          return Math.round(arg);
        case "ceil":
          return Math.ceil(arg);
        case "floor":
          return Math.floor(arg);
        case "log":
          if (arg <= 0) throw new Error("Logarithm of non-positive number.");
          return Math.log(arg);
        case "exp":
          return Math.exp(arg);
      }
    }

    // Numbers
    if (/^-?\d+(\.\d+)?$/.test(token)) {
      consume();
      const num = parseFloat(token);
      if (isNaN(num)) throw new Error(`Invalid number: ${token}`);
      return num;
    }

    throw new Error(`Unexpected token in math expression: '${token}'`);
  }

  function tokenize(str: string): string[] {
    const list: string[] = [];
    let i = 0;
    while (i < str.length) {
      const ch = str[i];
      if ("+-*/%^()".includes(ch)) {
        list.push(ch);
        i++;
      } else if (/\d|\./.test(ch)) {
        let numStr = "";
        while (i < str.length && (/\d|\./.test(str[i]))) {
          numStr += str[i];
          i++;
        }
        list.push(numStr);
      } else if (/[a-zA-Z]/.test(ch)) {
        let word = "";
        while (i < str.length && /[a-zA-Z]/.test(str[i])) {
          word += str[i];
          i++;
        }
        list.push(word.toLowerCase());
      } else {
        throw new Error(`Illegal character in expression: '${ch}'`);
      }
    }
    return list;
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error(`Unexpected trailing input: '${tokens.slice(pos).join(" ")}'`);
  }

  return Number(result.toFixed(8));
}
