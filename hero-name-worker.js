// Runs the flow through the letters of the name off the main thread. One job, then the page stops it.
importScripts('./HeroNameFlow.js?v=1');
onmessage = ({ data: { nx, ny, cover, wells, cell, seed } }) => {
  const rock = heroNameRock(nx, ny, cell, seed);
  const arrival = heroNameSpread(heroNameSolve({ nx, ny, cover, rock, wells }), cover, nx, ny);
  postMessage({ rock, arrival }, [rock.buffer, arrival.buffer]);
};
