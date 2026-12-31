const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const wins = (board: string, mark: string) =>
  lines.some(line => line.every(index => board[index] === mark));

/** Supply computed outcomes to the writer only for unambiguous, playable 3x3 boards. */
export function evaluateBoard(task: string) {
  const marks = task.toUpperCase();
  const turns = [...marks.matchAll(/\b([XO])\s+to\s+(?:move|play)\b/gi)];
  const boards = [...marks.matchAll(/(?<![XO.])([XO.]{3})[\s,|/]+([XO.]{3})[\s,|/]+([XO.]{3})(?![XO.])/g)];
  if (turns.length !== 1 || boards.length !== 1) return;
  const board = boards[0].slice(1).join("");
  const player = turns[0][1];
  const balance = board.split("X").length - board.split("O").length;
  if (balance !== (player === "X" ? 0 : 1) || wins(board, "X") || wins(board, "O") || !board.includes(".")) return;

  const scores = new Map<string, number>();
  const play = (s: string, i: number, mark: string) => s.slice(0, i) + mark + s.slice(i + 1);
  function best(s: string, mark: string): number {
    const known = scores.get(s);
    if (known !== undefined) return known;
    const other = mark === "X" ? "O" : "X";
    if (wins(s, other)) return -1;
    if (!s.includes(".")) return 0;
    let value = -1;
    for (let i = 0; i < 9 && value < 1; i++) {
      if (s[i] === ".") value = Math.max(value, -best(play(s, i, mark), other));
    }
    scores.set(s, value);
    return value;
  }
  const opponent = player === "X" ? "O" : "X";
  return Array.from(board, (cell, index) => {
    if (cell !== ".") return null;
    const next = play(board, index, player);
    const score = -best(next, opponent);
    return {
      row: 1 + Math.floor(index / 3), column: 1 + index % 3,
      blocksImmediateThreat: wins(play(board, index, opponent), opponent),
      outcome: wins(next, player) ? "immediate win" : score > 0 ? "win" : score < 0 ? "loss" : "draw",
    };
  }).filter(move => move !== null);
}
