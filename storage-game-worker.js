// storage-game-worker.js — runs the game off the main thread.
// In:  { type: 'open', id, site } | { type: 'do', id, call, args } | { type: 'step', id, count }
// Out: { type: 'opened', id, geometry, frame, prepared } | { type: 'frame', id, frame, result }
//      | { type: 'error', id, message }. args is the list of arguments of the call.
// The call 'frameAt' with args [year] gives the frame of a stored year. The game does not
// change.
// prepared holds the meshes and textures of the picture. The page gives it to
// view.setGeometry(geometry, prepared). It is null when this worker cannot make them.
importScripts('./ve2d-model.js?v=5', './storage-game-solver.js?v=2', './storage-game-engine.js?v=4');
// The picture can also make its meshes on the main thread, so the game goes on without it.
try { importScripts('./storage-game-view.js?v=2'); } catch (error) { /* prepared stays null */ }

const prepare = geometry => {
  try { return self.StorageGameView ? self.StorageGameView.prepare(geometry) : null; }
  catch (error) { return null; }
};

const CALLS = new Set(['addWell', 'moveWell', 'removeWell', 'setRate', 'start', 'stop', 'rewind', 'frame', 'frameAt']);
// These calls give a frame. The other calls give a result.
const FRAMES = new Set(['rewind', 'frame', 'frameAt']);
let game = null;

const send = (message, frame, more = []) => self.postMessage(message, [frame.h.buffer, frame.trail.buffer, frame.p.buffer, ...more]);

self.onmessage = ({ data }) => {
  const { type, id } = data;
  try {
    if (type === 'open') {
      game = StorageGame.create(data.site);
      const frame = game.frame();
      const prepared = prepare(game.geometry);
      send({ type: 'opened', id, geometry: game.geometry, frame, prepared }, frame, prepared ? self.StorageGameView.buffersOf(prepared) : []);
      return;
    }
    if (!game) throw new Error('no site is open');
    if (type === 'do') {
      if (!CALLS.has(data.call)) throw new Error(`unknown call: ${data.call}`);
      const value = game[data.call](...(data.args || []));
      const isFrame = FRAMES.has(data.call);
      const frame = isFrame ? value : game.frame();
      send({ type: 'frame', id, frame, result: isFrame ? null : value ?? null }, frame);
    } else if (type === 'step') {
      // Several steps give one frame. It holds the events of all of them.
      const events = [];
      let frame;
      for (let k = 0; k < Math.max(1, data.count || 1); k++) {
        frame = game.step();
        events.push(...frame.events);
        if (frame.phase !== 'inject' && frame.phase !== 'wait') break;
      }
      frame.events = events;
      send({ type: 'frame', id, frame, result: null }, frame);
    } else throw new Error(`unknown message: ${type}`);
  } catch (error) {
    self.postMessage({ type: 'error', id, message: String((error && error.message) || error) });
  }
};
