// One-shot request barrier: hold a real mutation, never replace its request or response.
export function createMutationBarrier(timeoutMs = 30000) {
  let current = null;
  function arm(expected) {
    if (current) throw new Error('Mutation barrier already armed');
    let entered, resume;
    const arrival = new Promise(resolve => { entered = resolve; });
    const continuation = new Promise(resolve => { resume = resolve; });
    const state = { expected: { ...expected }, matched: false, continuation, finish: null };
    const finish = allow => {
      if (current !== state) return;
      clearTimeout(timer);
      current = null;
      entered(false);
      resume(allow);
    };
    state.finish = finish;
    state.entered = entered;
    const timer = setTimeout(() => finish(false), timeoutMs);
    current = state;
    return {
      async reached() {
        if (!await arrival || current !== state) throw new Error('Mutation barrier not reached');
      },
      release() {
        if (current !== state || !state.matched) throw new Error('Mutation barrier cannot release');
        finish(true);
      },
      cancel() { finish(false); }
    };
  }
  async function hold(actual) {
    const state = current;
    if (!state) return;
    if (state.matched || ['method','id','revision'].some(key => state.expected[key] !== actual[key])) {
      state.finish(false);
      throw new Error('Unexpected mutation barrier request');
    }
    state.matched = true;
    state.entered(true);
    if (!await state.continuation) throw new Error('Mutation barrier cancelled or timed out');
  }
  return { arm, hold, cancel() { current?.finish(false); } };
}
