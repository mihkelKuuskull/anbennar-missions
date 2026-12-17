// The state carried down while describing nested blocks, and the types shared by the describe files.

import type { Block, KeyNode, Value } from '../parser';

/** Reading a block as conditions (trigger) or as things that happen (effect) */
export type Mode = 'trigger' | 'effect';

export interface DescribeOptions {
  /** show hidden_effect / hidden_trigger contents and the script behind custom tooltips */
  showHidden?: boolean;
  /** label expanded scripted triggers / effects with their name */
  markScripted?: boolean;
  /** show modifier descriptions under their effects */
  showModDesc?: boolean;
  /** 'country' or 'province': what the block is read in */
  scope?: string;
}

export interface Ctx {
  mode: Mode;
  /** inside a NOT: the next condition is read negated */
  neg: boolean;
  depth: number;
  /** 'country' or 'province' */
  scope: string;
  opts: DescribeOptions;
  /** the province id when the scope is one named province, for [This.GetName] in its tooltips */
  here?: string;
  /** the country in scope is another one (a subject, an ally, the owner…), not us: its capital is "Capital", not "Our capital" */
  foreign?: boolean;
}

/** What describing one node gives: one <li>, several, or nothing */
export type Out = string | string[] | null | undefined;

/** A node value, or something that may be a block */
export type Val = Value | null | undefined;

/** A trigger or effect with its own block shape. Returns undefined to fall back to the generic reading. */
export type Special = (value: Value, ctx: Ctx) => Out;

/**
 * One step of reading a node (see walk.ts). Returns undefined when the node isn't one it handles,
 * null when it handles the node by showing nothing.
 */
export type Handler = (node: KeyNode, ctx: Ctx, siblings: Block, index: number) => Out;

/** The context one level deeper, with some fields changed */
export function sub(ctx: Ctx, patch: Partial<Ctx>): Ctx {
  return Object.assign({}, ctx, patch, { depth: ctx.depth + 1 });
}

/** A value's children: none unless it's a block */
export const asBlock = (value: Val) => Array.isArray(value) ? value : [];

/**
 * The table without its empty entries. Tables list some keys with null on purpose: it notes that the key
 * is known and left to another reading (a special handler or the fallback).
 */
export function dropEmpty<T>(table: Record<string, T | null | undefined | ''>) {
  for (const key of Object.keys(table)) {
    if (!table[key]) {
      delete table[key];
    }
  }
  return table as Record<string, T>;
}
