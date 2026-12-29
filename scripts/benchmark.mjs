import path from 'path';
import { fileURLToPath } from 'url';
import { BrilliantEngine, START_FEN, resolveEnginePath } from '../brilliantEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const useMock = process.argv.includes('--mock');

const POSITIONS = [
  { name: 'Startstellung', fen: START_FEN },
  { name: 'Greek Gift', fen: 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1' },
  { name: 'Royal Fork', fen: 'r3k2r/pp3ppp/4q3/1N6/8/8/PPP1PPPP/R2QK2R w KQkq - 0 1' }
];
const MODES = ['pure', 'brilliant', 'trickieless'];

async function main() {
  const engineOpts = useMock
    ? {
        enginePath: process.execPath,
        engineArgs: [path.resolve(__dirname, '..', 'test', 'mock-uci.mjs')],
        defaultDepth: 8,
        defaultMultiPV: 4
      }
    : {
        enginePath: resolveEnginePath(),
        defaultDepth: 12,
        defaultMultiPV: 6
      };

  const eng = new BrilliantEngine(engineOpts);
  try {
    await eng.init();
    console.log(`Benchmark: ${eng.engineName || path.basename(eng.enginePath)} (${useMock ? 'Mock' : 'Nativ'})`);
    console.log('--------------------------------------------------------------------------');
    console.log('Stellung         | Modus       | Zug     | Tiefe | NPS         | Zeit');
    console.log('--------------------------------------------------------------------------');

    for (const pos of POSITIONS) {
      for (const mode of MODES) {
        const t0 = Date.now();
        const res = await eng.analyze(pos.fen, {
          depth: useMock ? 8 : 12,
          multiPV: mode === 'pure' ? 1 : 6,
          pureMode: mode === 'pure',
          style: mode,
          sacrificeProbe: mode !== 'pure',
          brilliantLookahead: false,
          deepVerify: false,
          noCache: true
        });
        const elapsed = Date.now() - t0;
        const nps = res?.telemetry?.nps ? `${Math.round(res.telemetry.nps / 1000)} kN/s` : '–';
        console.log(
          `${pos.name.padEnd(16)} | ${mode.padEnd(11)} | ${(res?.san || res?.move || '–').padEnd(7)} | ${String(res?.depth || 0).padEnd(5)} | ${nps.padEnd(11)} | ${elapsed} ms`
        );
      }
    }
    console.log('--------------------------------------------------------------------------');
  } finally {
    await eng.close();
  }
}

main().catch((err) => {
  console.error('Benchmark fehlgeschlagen:', err.message);
  process.exit(1);
});
