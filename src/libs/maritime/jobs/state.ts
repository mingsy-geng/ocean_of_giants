// The job engine's state (engine.ts): the GOs given and how each task ended, the GO's granularity, and a call's
// confidence step by step.
import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { resource } from '../../../kernel';
import { GoSource } from '../events';

/** A GO given: by whom, at what confidence, and how the task ended. */
export const GoRecord = Type.Object(
  {
    t: Type.Number(),
    p: Type.Number(),
    crew: Type.String(),
    step: Type.String(),
    source: GoSource,
    outcome: Type.Union([Type.Literal('completed'), Type.Literal('aborted'), Type.Null()]),
  },
  { description: 'A GO given: by whom, at what confidence, and how the task ended.' },
);

export type GoRecord = Static<typeof GoRecord>;

export const JobsState = Type.Object({
  granularity: doc(
    Type.Union([Type.Literal('task'), Type.Literal('lift')]),
    "'task': one GO commits a task's critical steps; 'lift': a GO per step.",
  ),
  gos: Type.Array(GoRecord),
});

export type JobsState = Static<typeof JobsState>;

export const StepForecast = Type.Object({
  id: Type.String(),
  label: Type.String(),
  short: Type.String(),
  start: Type.Number(),
  hours: Type.Number(),
  p: Type.Number(),
});

export type StepForecast = Static<typeof StepForecast>;

export const Confidence = Type.Object({
  steps: Type.Array(StepForecast),
  p: Type.Number(),
  end: Type.Number(),
  weakest: Type.Union([StepForecast, Type.Null()]),
});

export type Confidence = Static<typeof Confidence>;

export const JOBS = resource('jobs', JobsState, (): JobsState => ({ granularity: 'task', gos: [] }));
