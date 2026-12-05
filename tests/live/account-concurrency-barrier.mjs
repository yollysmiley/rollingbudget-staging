// A cancelled barrier remains armed until its caller drains the pending mutation.
// A late request must fail rather than bypass a timed-out barrier.
export function createMutationBarrier(timeoutMs = 30000) {
  let current = null;
  function arm(expected) {
    if (current) throw new Error('Mutation barrier already armed');
    let entered, resume;
    const arrival = new Promise(resolve => { entered = resolve; });
    const continuation = new Promise(resolve => { resume = resolve; });
    const state = { expected: { ...expected }, status: 'waiting', entered, continuation, cancel: null };
    function cancel() {
      if (current !== state || state.status === 'cancelled') return;
      clearTimeout(timer);
      state.status = 'cancelled';
      entered(false);
      resume(false);
    }
    state.cancel = cancel;
    const timer = setTimeout(cancel, timeoutMs);
    current = state;
    return {
      async reached() {
        if (!await arrival || current !== state || state.status !== 'held') throw new Error('Mutation barrier not reached');
      },
      release() {
        if (current !== state || state.status !== 'held') throw new Error('Mutation barrier cannot release');
        clearTimeout(timer);
        state.status = 'released';
        resume(true);
      },
      cancel,
      // Dispose only after the pending service operation has settled.
      dispose() {
        if (current === state) {
          cancel();
          current = null;
        }
      }
    };
  }
  async function hold(actual) {
    const state = current;
    if (!state) return;
    if (state.status !== 'waiting' || ['method','id','revision'].some(key => state.expected[key] !== actual[key])) {
      state.cancel();
      throw new Error('Unexpected or cancelled mutation barrier request');
    }
    state.status = 'held';
    state.entered(true);
    if (!await state.continuation) throw new Error('Mutation barrier cancelled or timed out');
  }
  return { arm, hold, cancel() { current?.cancel(); } };
}
