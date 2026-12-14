export function inputState(send) {
  const held = new Map();
  function update(id, codes) {
    const before = new Set([...held.values()].flat());
    if (codes.length) held.set(id, codes);
    else held.delete(id);
    const after = new Set([...held.values()].flat());
    for (const k of before) if (!after.has(k)) send(k, false);
    for (const k of after) if (!before.has(k)) send(k, true);
  }
  return {
    update,
    clear() {
      for (const id of [...held.keys()]) update(id, []);
    },
  };
}
