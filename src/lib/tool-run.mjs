// A run may pause for review before the user makes a final selection. Only
// signal its lifecycle, never attach inputs, errors, files or results.
export function toolRun() {
  let running = false;
  function start() {
    running = true;
    window.dispatchEvent(new Event('qilivo:tool-start'));
  }
  function success() {
    if (!running) return;
    running = false;
    window.dispatchEvent(new Event('qilivo:tool-success'));
  }
  function error() {
    if (!running) return;
    running = false;
    window.dispatchEvent(new Event('qilivo:tool-error'));
  }
  return {
    start, success, error,
    resume() { if (!running) start(); },
    cancel() { running = false; },
  };
}

// Live tools render each keystroke. Count an editing burst once, using only
// its final state. Selects and buttons can commit immediately.
export function liveToolRun() {
  const run = toolRun();
  let timer;
  return (valid, commit = false) => {
    clearTimeout(timer);
    run.resume();
    const finish = valid ? run.success : run.error;
    if (commit) finish();
    else timer = window.setTimeout(finish, 650);
  };
}
