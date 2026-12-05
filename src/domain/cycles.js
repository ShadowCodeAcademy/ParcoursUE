/**
 * Detection de cycles dans un graphe oriente, a partir de ses aretes.
 *
 * Les aretes sont fournies dans le sens "from est prerequis de to".
 * Utilise par F4 : si la detection Cypher/APOC n'est pas disponible sur
 * l'instance Neo4j, l'API retombe sur cet algorithme (parcours en
 * profondeur avec coloration blanc/gris/noir).
 *
 * Retour : [{ cycle: [codes...], longueur }] (le premier code est repete
 * a la fin du cycle pour la lisibilite).
 */
export function findCyclesFromEdges(edges, limit = 10) {
  const adjacency = new Map();
  const nodes = new Set();

  for (const { from, to } of edges) {
    if (!from || !to) continue;
    nodes.add(from);
    nodes.add(to);
    if (!adjacency.has(from)) adjacency.set(from, []);
    adjacency.get(from).push(to);
  }

  for (const list of adjacency.values()) list.sort();

  const state = new Map(); // 0 = blanc, 1 = gris (en cours), 2 = noir
  const stack = [];
  const cycles = [];
  const seen = new Set();

  const visit = (node) => {
    if (cycles.length >= limit) return;
    state.set(node, 1);
    stack.push(node);

    for (const neighbour of adjacency.get(node) || []) {
      if (cycles.length >= limit) break;
      const colour = state.get(neighbour) || 0;
      if (colour === 1) {
        const start = stack.indexOf(neighbour);
        const cycle = stack.slice(start).concat(neighbour);
        const key = [...new Set(cycle)].sort().join(">");
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push({ cycle, longueur: cycle.length - 1 });
        }
      } else if (colour === 0) {
        visit(neighbour);
      }
    }

    stack.pop();
    state.set(node, 2);
  };

  for (const node of [...nodes].sort()) {
    if ((state.get(node) || 0) === 0) visit(node);
    if (cycles.length >= limit) break;
  }

  return cycles;
}

export default findCyclesFromEdges;
