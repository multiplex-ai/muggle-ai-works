/** Shared types for the eval-data check. */

/** Inspects one eval family's files in a brain checkout and returns one line per problem. */
export type EvalFamilyInspector = (brainDir: string) => string[];

/** An eval family and how its files are inspected. */
export interface EvalFamily {
  name: string;
  inspect: EvalFamilyInspector;
}

/**
 * What may sit under a field: `Anything`, an object holding only `fields`, or
 * a map whose every entry has one shape. A list stands for the shape of its
 * entries, at any depth.
 */
export type FieldShape =
  | FieldShapeKind.Anything
  | { kind: FieldShapeKind.Fields; fields: Record<string, FieldShape> }
  | { kind: FieldShapeKind.Map; entry: FieldShape };

/** The kinds of field shape. */
export enum FieldShapeKind {
  Anything = "anything",
  Fields = "fields",
  Map = "map",
}

/** Every key of `T`, optional ones included: adding a field to `T` fails the typecheck until it is listed. */
export type FieldsOf<T> = Record<keyof T, FieldShape>;

/** One query of the routing eval set. */
export interface RoutingQuery {
  query: string;
  expected_skill: string;
  note: string;
}
