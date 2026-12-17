/**
 * Run `task` one at a time. Calls made while it is running collapse into a
 * single follow-up run, so a slow server never gets a backlog:
 *
 *   calls  a  b  c  d
 *   runs   [--a--][--d--]
 */
export function singleFlight(task: () => Promise<void>) {
  let busy = false;
  let queued = false;

  async function drain() {
    busy = true;
    try {
      do {
        queued = false;
        await task();
      } while (queued);
    } finally {
      busy = false;
    }
  }

  return {
    run() {
      if (busy) {
        queued = true;
        return;
      }
      void drain();
    },
    /** Drop the follow-up run; the one in flight still finishes. */
    cancel() {
      queued = false;
    },
  };
}
