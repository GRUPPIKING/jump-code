// Our own pixel badges for the providers, drawn as text. They are not the providers' logos.
const ART = {
  claude: ['....#....', '.#..#..#.', '..#.#.#..', '...###...', '#########', '...###...', '..#.#.#..', '.#..#..#.', '....#....'],
  codex: ['..#####..', '.#.....#.', '#...#...#', '#..###..#', '#.#####.#', '#..###..#', '#...#...#', '.#.....#.', '..#####..'],
  gemini: ['....#....', '....#....', '...###...', '..#####..', '#########', '..#####..', '...###...', '....#....', '....#....'],
  opencode: ['##.......', '.##......', '..##.....', '...##....', '..##.....', '.##......', '##.......', '....#####', '....#####'],
  acp: ['....#....', '.#######.', '#########', '##..#..##', '##..#..##', '#########', '#.#####.#', '..#...#..', '.##...##.'],
};
const draw = rows => `<svg viewBox="0 0 9 9" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><path d="${rows.flatMap((r, y) => [...r.matchAll(/#+/g)].map(m => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`)).join('')}"/></svg>`;
export default Object.fromEntries(Object.entries(ART).map(([k, v]) => [k, draw(v)]));
