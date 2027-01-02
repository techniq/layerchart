/*
 * A smaller version of `interpolatePath` from `d3-interpolate-path`:
 *
 * Copyright 2016, Peter Beshai
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without modification,
 * are permitted provided that the following conditions are met:
 *
 * * Redistributions of source code must retain the above copyright notice, this
 *   list of conditions and the following disclaimer.
 *
 * * Redistributions in binary form must reproduce the above copyright notice,
 *   this list of conditions and the following disclaimer in the documentation
 *   and/or other materials provided with the distribution.
 *
 * * Neither the name of the author nor the names of contributors may be used to
 *   endorse or promote products derived from this software without specific prior
 *   written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
 * ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

type Command = { type: string } & Record<string, number>;

/** What each path command takes, in either case */
const args: Record<string, string[]> = {};
for (const [type, names] of Object.entries({
  M: 'x y',
  L: 'x y',
  H: 'x',
  V: 'y',
  C: 'x1 y1 x2 y2 x y',
  S: 'x2 y2 x y',
  Q: 'x1 y1 x y',
  T: 'x y',
  A: 'rx ry rotation large sweep x y',
  Z: '',
})) {
  args[type] = args[type.toLowerCase()] = names ? names.split(' ') : [];
}

/** The end point's `x` / `y` for a control point's `x1`, `y2`, ... */
const endOf: Record<string, string> = { x1: 'x', y1: 'y', x2: 'x', y2: 'y' };

function parse(d: string | null | undefined) {
  const tokens = d?.match(/[MLCSTQAHVZmlcstqahv]|-?[\d.e+-]+/g) ?? [];
  const commands: Command[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const names = args[tokens[i]];
    if (!names) continue;
    const command = { type: tokens[i] } as Command;
    for (const name of names) command[name] = +tokens[++i];
    commands.push(command);
  }
  return commands;
}

/** The segment drawn by `to`, starting where `from` ends, as `count` segments */
function split(from: Command, to: Command, count: number): Command[] {
  if (!'LQC'.includes(to.type)) {
    const repeated = (from.type === 'M' ? { ...from, type: 'L' } : from) as Command;
    return [...Array(count - 1).fill(repeated), to];
  }

  let rest = [[from.x, from.y]];
  if (to.x1 != null) rest.push([to.x1, to.y1]);
  if (to.x2 != null) rest.push([to.x2, to.y2]);
  rest.push([to.x, to.y]);

  const segments: Command[] = [];
  for (let i = 0; i < count; i++) {
    let segment = rest;
    if (i < count - 1) {
      // Cut off the next piece (de Casteljau's algorithm)
      const step = 1 / count;
      const t = step / (1 - step * i);
      segment = [];
      const remaining: number[][] = [];
      let points = rest;
      while (points.length) {
        segment.push(points[0]);
        remaining.unshift(points[points.length - 1]);
        const previous = points;
        points = previous
          .slice(1)
          .map((p, j) => [
            (1 - t) * previous[j][0] + t * p[0],
            (1 - t) * previous[j][1] + t * p[1],
          ]);
      }
      rest = remaining;
    }

    const command = { type: 'LQC'[segment.length - 2] } as Command;
    for (let j = 1; j < segment.length; j++) {
      const n = j === segment.length - 1 ? '' : j;
      command[`x${n}`] = segment[j][0];
      command[`y${n}`] = segment[j][1];
    }
    segments.push(command);
  }
  return segments;
}

/** `commands` with segments split until there are as many as in `reference` */
function extend(commands: Command[], reference: Command[]) {
  const last = commands.length - 1;
  const count = reference.length - 1;
  const pieces: number[] = [];
  for (let i = 0; i < count; i++) {
    const index = Math.floor((last / count) * i);
    pieces[index] = (pieces[index] ?? 0) + 1;
  }

  const extended = [commands[0]];
  pieces.forEach((n, i) => {
    if (i < last) {
      extended.push(...split(commands[i], commands[i + 1], n));
    } else {
      // A lone point has no segment to split, so it's repeated
      extended.push(...Array(n).fill({ ...commands[i], type: 'L' }));
    }
  });
  return extended;
}

/** `command` as the type of `target`, drawing the same */
function convert(command: Command, target: Command) {
  if (command.type === target.type || target.type.toUpperCase() === 'M') return command;
  const converted = { type: target.type } as Command;
  for (const name of args[target.type]) {
    converted[name] =
      command[name] ??
      (name === 'rotation' || name === 'large' || name === 'sweep'
        ? target[name]
        : (command[endOf[name]] ?? 0));
  }
  return converted;
}

const isClosed = (commands: Command[]) =>
  !commands.length || commands[commands.length - 1].type === 'Z';

/**
 * Interpolate between two path `d` strings, splitting the segments of the one with fewer so points
 * grow out of (or into) the line rather than popping in where they end up
 */
export function interpolatePath(from: string | null | undefined, to: string | null | undefined) {
  let a = parse(from);
  let b = parse(to);
  if (!a.length && !b.length) return () => '';

  const end = isClosed(a) && isClosed(b) ? 'Z' : '';
  if (a.length && isClosed(a)) a.pop();
  if (b.length && isClosed(b)) b.pop();

  // Out of the first point, or into it
  if (!a.length) a.push(b[0]);
  if (!b.length) b.push(a[0]);

  if (a.length < b.length) a = extend(a, b);
  else if (b.length < a.length) b = extend(b, a);

  a = a.map((command, i) => convert(command, b[i]));

  return (t: number) => {
    // The path itself, without the segments split for interpolating
    if (t === 1) return to ?? '';

    let d = '';
    for (let i = 0; i < a.length; i++) {
      const start = a[i];
      const names = args[start.type];
      d += start.type;
      for (let j = 0; j < names.length; j++) {
        const name = names[j];
        let value = start[name];
        if (t !== 0) {
          // A gap in `to` (`M`) has only an end point for a curve to close in on
          const target = b[i][name] ?? b[i][endOf[name]] ?? value;
          value = (1 - t) * value + t * target;
          if (name === 'large' || name === 'sweep') value = Math.round(value);
        }
        d += j ? `,${value}` : value;
      }
    }
    return d + end;
  };
}
