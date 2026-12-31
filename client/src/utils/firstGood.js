// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// asks one after another: the next one when the last has failed or is slow. who was slow can still be the first with an answer
export function firstGood(list, ask, slow) {
  return new Promise((resolve, reject) => {
    let next = 0;
    let waiting = 0;
    let timer;
    const step = () => {
      clearTimeout(timer);
      if (next >= list.length) return;
      const one = list[next++];
      waiting += 1;
      if (next < list.length) timer = setTimeout(step, slow);
      ask(one).then((answer) => {
        clearTimeout(timer);
        next = list.length;
        resolve(answer);
      }, (err) => {
        waiting -= 1;
        if (next < list.length) step();
        else if (!waiting) reject(err);
      });
    };
    if (list.length) step();
    else reject(new Error('nothing to ask'));
  });
}
