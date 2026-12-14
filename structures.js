/* structures.js: reusable data structure classes (no UI code here) */

// Min-Heap Priority Queue: lowest priority number is served first,
// ties are broken by arrival order (FIFO).  Insert/extract = O(log n).
class PriorityQueue {
  constructor(){ this.h = []; this.count = 0; }
  _less(a,b){ return a.p < b.p || (a.p === b.p && a.order < b.order); }
  get size(){ return this.h.length; }
  push(item, p){
    this.h.push({item, p, order:this.count++});
    let i = this.h.length-1;
    while(i>0){
      const par = (i-1)>>1;
      if(!this._less(this.h[i], this.h[par])) break;
      [this.h[i], this.h[par]] = [this.h[par], this.h[i]]; i = par;
    }
  }
  pop(){
    if(!this.h.length) return null;
    const top = this.h[0], last = this.h.pop();
    if(this.h.length){
      this.h[0] = last; let i = 0;
      for(;;){
        let l = 2*i+1, r = l+1, m = i;
        if(l<this.h.length && this._less(this.h[l], this.h[m])) m = l;
        if(r<this.h.length && this._less(this.h[r], this.h[m])) m = r;
        if(m===i) break;
        [this.h[i], this.h[m]] = [this.h[m], this.h[i]]; i = m;
      }
    }
    return top.item;
  }
}

// Trie (prefix tree): auto-complete for resident names. Search cost depends
// on the prefix length, not on how many residents there are.
class Trie {
  constructor(){ this.root = {kids:new Map(), ids:[]}; }
  insert(word, id){
    let n = this.root;
    for(const ch of word.toLowerCase()){
      if(!n.kids.has(ch)) n.kids.set(ch, {kids:new Map(), ids:[]});
      n = n.kids.get(ch);
    }
    n.ids.push(id);
  }
  startsWith(prefix, limit=8){
    let n = this.root;
    for(const ch of prefix.toLowerCase()){ n = n.kids.get(ch); if(!n) return []; }
    const out = [];
    const walk = node => {            // depth-first walk, stops at limit
      for(const id of node.ids){ if(out.length>=limit) return; out.push(id); }
      for(const k of node.kids.values()){ if(out.length>=limit) return; walk(k); }
    };
    walk(n); return out;
  }
}

// Queue (FIFO): array with a moving head index, so dequeue is O(1).
class Queue {
  constructor(){ this.items = []; this.head = 0; }
  get size(){ return this.items.length - this.head; }
  enqueue(x){ this.items.push(x); }
  dequeue(){
    if(!this.size) return null;
    const x = this.items[this.head++];
    if(this.head > 32 && this.head*2 > this.items.length){ this.items = this.items.slice(this.head); this.head = 0; }
    return x;
  }
  peek(){ return this.size ? this.items[this.head] : null; }
}

// Stack (LIFO): last item pushed is the first one out.
class Stack {
  constructor(){ this.items = []; }
  get size(){ return this.items.length; }
  push(x){ this.items.push(x); }
  pop(){ return this.items.pop() ?? null; }
  peek(){ return this.items[this.items.length-1] ?? null; }
  topFirst(limit=Infinity){ return this.items.slice(-limit).reverse(); }
}

// Graph (adjacency list) with Dijkstra's shortest path.
// Each node maps to a list of {to, w} edges. Uses the PriorityQueue above.
class Graph {
  constructor(){ this.adj = new Map(); }
  addNode(n){ if(!this.adj.has(n)) this.adj.set(n, []); }
  addEdge(a, b, w=1){ this.addNode(a); this.addNode(b); this.adj.get(a).push({to:b, w}); this.adj.get(b).push({to:a, w}); }
  shortestPath(start, end){
    const dist = new Map([[start, 0]]), prev = new Map(), pq = new PriorityQueue();
    pq.push(start, 0);
    while(pq.size){
      const u = pq.pop(), du = dist.get(u);
      if(u === end) break;
      for(const {to, w} of this.adj.get(u) || []){
        const nd = du + w;
        if(nd < (dist.get(to) ?? Infinity)){ dist.set(to, nd); prev.set(to, u); pq.push(to, nd); }
      }
    }
    if(!dist.has(end)) return null;
    const path = []; for(let n = end; n !== undefined; n = prev.get(n)) path.unshift(n);
    return {distance: dist.get(end), path};
  }
}

// Sorted intervals: bookings kept sorted by start time. Binary search finds
// where a new interval belongs in O(log n) and checks only its two neighbours.
class SortedIntervals {
  constructor(){ this.items = []; }
  _lowerBound(start){
    let lo = 0, hi = this.items.length;
    while(lo < hi){ const mid = (lo+hi)>>1; if(this.items[mid].start < start) lo = mid+1; else hi = mid; }
    return lo;
  }
  overlaps(start, end){
    const i = this._lowerBound(start), prev = this.items[i-1], next = this.items[i];
    return !!((prev && prev.end > start) || (next && next.start < end));
  }
  add(start, end, data){
    if(end <= start || this.overlaps(start, end)) return false;
    this.items.splice(this._lowerBound(start), 0, {start, end, data});
    return true;
  }
}

if (typeof module !== "undefined") module.exports = { PriorityQueue, Trie, Queue, Stack, Graph, SortedIntervals };
