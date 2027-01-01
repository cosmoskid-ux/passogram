import { reversiMoves, SEAT_COLOURS, type Match } from "./api";

type BoardProps = { match: Match; canPlay: boolean; onMove: (move: object) => void };
const seatStyle = (value: number) => ({ ["--seat" as string]: SEAT_COLOURS[value - 1] ?? "transparent" });

function TicTacToe({ match, canPlay, onMove }: BoardProps) {
  return <div className="game-board game-ttt">
    {(match.state.board ?? []).map((value, cell) => <button type="button" key={cell} style={seatStyle(value)}
      className={match.state.last === cell ? "is-last" : ""} disabled={!canPlay || value !== 0}
      aria-label={`Square ${cell + 1}${value ? (value === 1 ? ", X" : ", O") : ", empty"}`} onClick={() => onMove({ cell })}>
      {value ? <span className="game-mark">{value === 1 ? "✕" : "○"}</span> : null}
    </button>)}
  </div>;
}

function ConnectFour({ match, canPlay, onMove }: BoardProps) {
  const board = match.state.board ?? [];
  return <div className="game-board game-c4">
    {[0, 1, 2, 3, 4, 5, 6].map(column => <button type="button" key={column} className="game-c4-column"
      disabled={!canPlay || board[column] !== 0} aria-label={`Drop in column ${column + 1}`} onClick={() => onMove({ column })}>
      {[0, 1, 2, 3, 4, 5].map(row => {
        const index = row * 7 + column;
        return <i key={row} style={{ ...seatStyle(board[index]), ["--row" as string]: row + 1 }}
          className={`${board[index] ? "is-filled" : ""} ${match.state.last === index ? "is-last" : ""}`} />;
      })}
    </button>)}
  </div>;
}

function Reversi({ match, canPlay, onMove }: BoardProps) {
  const board = match.state.board ?? [];
  const hints = new Set(canPlay ? reversiMoves(board, match.turn + 1) : []);
  return <div className="game-board game-reversi">
    {board.map((value, cell) => <button type="button" key={cell} disabled={!hints.has(cell)}
      className={`${hints.has(cell) ? "is-hint" : ""} ${match.state.last === cell ? "is-last" : ""}`}
      aria-label={`Row ${Math.floor(cell / 8) + 1}, column ${(cell % 8) + 1}${value ? `, player ${value}` : hints.has(cell) ? ", playable" : ", empty"}`}
      onClick={() => onMove({ cell })}>
      {/* The key restarts the flip animation when a disc changes colour. */}
      {value ? <i key={value} style={seatStyle(value)} /> : null}
    </button>)}
  </div>;
}

function DotsAndBoxes({ match, canPlay, onMove }: BoardProps) {
  const { h = [], v = [], boxes = [], last } = match.state;
  // A 9x9 grid alternating dots, lines and boxes.
  return <div className="game-board game-dots">
    {Array.from({ length: 81 }, (_, i) => {
      const row = Math.floor(i / 9), column = i % 9;
      const r = Math.floor(row / 2), c = Math.floor(column / 2);
      if (row % 2 === 0 && column % 2 === 0) return <span key={i} className="game-dot" />;
      if (row % 2 === 1 && column % 2 === 1) {
        const value = boxes[r * 4 + c];
        return <span key={i} className={`game-box ${value ? "is-claimed" : ""}`} style={seatStyle(value)}>{value ? `P${value}` : ""}</span>;
      }
      const edge = row % 2 === 0 ? "h" : "v";
      const index = edge === "h" ? r * 4 + c : r * 5 + c;
      const value = (edge === "h" ? h : v)[index];
      return <button type="button" key={i} style={seatStyle(value)} disabled={!canPlay || value !== 0}
        className={`game-edge game-edge-${edge} ${value ? "is-drawn" : ""} ${last === edge + index ? "is-last" : ""}`}
        aria-label={`${edge === "h" ? "Horizontal" : "Vertical"} line, row ${r + 1}, position ${c + 1}${value ? ", drawn" : ""}`}
        onClick={() => onMove({ edge, index })} />;
    })}
  </div>;
}

export function GameBoard(props: BoardProps) {
  switch (props.match.game_id) {
    case "tic-tac-toe": return <TicTacToe {...props} />;
    case "connect-four": return <ConnectFour {...props} />;
    case "reversi": return <Reversi {...props} />;
    case "dots-and-boxes": return <DotsAndBoxes {...props} />;
    default: return <p className="game-empty">Update Passogram to play this game.</p>;
  }
}
