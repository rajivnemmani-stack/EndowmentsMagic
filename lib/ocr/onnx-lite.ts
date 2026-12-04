/**
 * Minimal ONNX reader: just enough protobuf decoding to pull the graph (op types, attributes)
 * and the float initializers out of a small model file. Lets us run the MNIST digit CNN in
 * plain TypeScript instead of shipping the 15 MB onnxruntime WASM to the browser.
 */

class Reader {
  pos = 0;
  constructor(
    private buf: Uint8Array,
    private end = buf.length,
  ) {}
  done() {
    return this.pos >= this.end;
  }
  varint(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      const b = this.buf[this.pos++];
      // use multiplication so values above 2^31 (int64 dims) stay correct up to 2^53
      result += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) return result;
      shift += 7;
    }
  }
  tag() {
    const t = this.varint();
    return { field: Math.floor(t / 8), wire: t & 7 };
  }
  bytes(): Uint8Array {
    const len = this.varint();
    const out = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }
  sub(): Reader {
    const len = this.varint();
    const r = new Reader(this.buf, this.pos + len);
    r.pos = this.pos;
    this.pos += len;
    return r;
  }
  float32(): number {
    const v = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 4).getFloat32(0, true);
    this.pos += 4;
    return v;
  }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) {
      const len = this.varint(); // read first: `pos += varint()` would use the stale pos
      this.pos += len;
    }
    else if (wire === 5) this.pos += 4;
    else throw new Error(`onnx-lite: unsupported wire type ${wire}`);
  }
}

const utf8 = new TextDecoder();

export interface Tensor {
  name: string;
  dims: number[];
  data: Float32Array;
}
export interface OnnxNode {
  opType: string;
  name: string;
  inputs: string[];
  outputs: string[];
  attrs: Record<string, number | number[] | string>;
}
export interface OnnxGraph {
  nodes: OnnxNode[];
  initializers: Map<string, Tensor>;
}

function readTensor(r: Reader): Tensor {
  const t: Tensor = { name: "", dims: [], data: new Float32Array(0) };
  const floats: number[] = [];
  let raw: Uint8Array | null = null;
  let int64s: number[] = [];
  let dataType = 1;
  while (!r.done()) {
    const { field, wire } = r.tag();
    if (field === 1) {
      if (wire === 2) {
        const s = r.sub();
        while (!s.done()) t.dims.push(s.varint());
      } else t.dims.push(r.varint());
    } else if (field === 2) dataType = r.varint();
    else if (field === 4) {
      if (wire === 2) {
        const s = r.sub();
        while (!s.done()) floats.push(s.float32());
      } else floats.push(r.float32());
    } else if (field === 7) {
      if (wire === 2) {
        const s = r.sub();
        while (!s.done()) int64s.push(s.varint());
      } else int64s.push(r.varint());
    } else if (field === 8) t.name = utf8.decode(r.bytes());
    else if (field === 9) raw = r.bytes();
    else r.skip(wire);
  }
  if (dataType === 1) {
    if (raw) {
      const copy = raw.slice(); // aligned copy
      t.data = new Float32Array(copy.buffer, 0, copy.byteLength / 4);
    } else t.data = Float32Array.from(floats);
  } else if (dataType === 7) {
    if (raw) {
      const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      int64s = [];
      for (let i = 0; i < raw.byteLength; i += 8) int64s.push(Number(dv.getBigInt64(i, true)));
    }
    t.data = Float32Array.from(int64s);
  }
  return t;
}

function readAttr(r: Reader): [string, number | number[] | string] {
  let name = "";
  let value: number | number[] | string = 0;
  const ints: number[] = [];
  while (!r.done()) {
    const { field, wire } = r.tag();
    if (field === 1) name = utf8.decode(r.bytes());
    else if (field === 2) value = r.float32();
    else if (field === 3) value = r.varint();
    else if (field === 4) value = utf8.decode(r.bytes());
    else if (field === 8) {
      if (wire === 2) {
        const s = r.sub();
        while (!s.done()) ints.push(s.varint());
      } else ints.push(r.varint());
      value = ints;
    } else r.skip(wire);
  }
  return [name, value];
}

function readNode(r: Reader): OnnxNode {
  const n: OnnxNode = { opType: "", name: "", inputs: [], outputs: [], attrs: {} };
  while (!r.done()) {
    const { field, wire } = r.tag();
    if (field === 1) n.inputs.push(utf8.decode(r.bytes()));
    else if (field === 2) n.outputs.push(utf8.decode(r.bytes()));
    else if (field === 3) n.name = utf8.decode(r.bytes());
    else if (field === 4) n.opType = utf8.decode(r.bytes());
    else if (field === 5) {
      const [k, v] = readAttr(r.sub());
      n.attrs[k] = v;
    } else r.skip(wire);
  }
  return n;
}

export function parseOnnx(bytes: Uint8Array): OnnxGraph {
  const model = new Reader(bytes);
  while (!model.done()) {
    const { field, wire } = model.tag();
    if (field !== 7) {
      model.skip(wire);
      continue;
    }
    const g = model.sub();
    const graph: OnnxGraph = { nodes: [], initializers: new Map() };
    while (!g.done()) {
      const { field: f, wire: w } = g.tag();
      if (f === 1) graph.nodes.push(readNode(g.sub()));
      else if (f === 5) {
        const t = readTensor(g.sub());
        graph.initializers.set(t.name, t);
      } else g.skip(w);
    }
    return graph;
  }
  throw new Error("onnx-lite: no graph in model");
}
